# Maize Urgent Care — shared contract

This file is the single source of truth for Nathan, his teammate, Grok Comp Bot 1, and Grok Comp Bot 2. The app lives in `maize-urgent-care/`. Build only against this file.

Product narrative and screens stay in [`context/ideas/clinic-front-desk.md`](../context/ideas/clinic-front-desk.md). The shared stack stays in [`context/architecture.md`](../context/architecture.md) (PR #1, branch `cursor/add-project-context-docs-f615`). If those docs and this file disagree, **this file wins**.

The local prototype stored red-flag acks, the original ESI, the event log, and providers in a `staff-meta.json` sidecar, and it used a shorter patient status set (`waiting` / `triaged` / `roomed` / `in_visit` / `completed`). Those sidecar keys and the statuses `triaged`, `roomed`, and `in_visit` are retired. The tables below are the homes for that state.

All examples are fictional. Synthetic patients and staff only. Never commit real patient data, webhook URLs, or tokens.

## App and environment

One Next.js app (TypeScript, Tailwind, App Router) in `maize-urgent-care/`: patient routes and a `/staff` route group. Prisma uses **Postgres** locally and on Neon. `DATABASE_URL` is the pooled connection. `DIRECT_URL` is the direct connection Prisma uses for migrations.

Prisma fields are camelCase. Webhook and callback JSON is snake_case. `GET /api/patients/:id` uses the camelCase keys `roomId` and `roomName` (see Patient status GET).

Env var names, and no others:

| Name | Use |
| --- | --- |
| `DATABASE_URL` | Pooled Postgres URL (Neon pooler, or the same URL as `DIRECT_URL` locally) |
| `DIRECT_URL` | Direct Postgres URL for migrations. On Neon, the non-pooled host |
| `APP_BASE_URL` | Public origin with no trailing slash. Callback URLs are `${APP_BASE_URL}` plus the path |
| `GROKBOT_TRIAGE_WEBHOOK_URL` | Workflow 1. Grok Comp Bot 1 |
| `GROKBOT_DISCHARGE_WEBHOOK_URL` | Workflow 2. Grok Comp Bot 2 |
| `GROKBOT_SCENARIO_WEBHOOK_URL` | Scenario buttons, when set. Grok Comp Bot 2. When unset, `lib/scenario.ts` runs instead |
| `GROKBOT_TRIAGE_WEBHOOK_SECRET` | Signing secret for Workflow 1. Wins over the shared secret |
| `GROKBOT_DISCHARGE_WEBHOOK_SECRET` | Signing secret for Workflow 2. Wins over the shared secret |
| `GROKBOT_SCENARIO_WEBHOOK_SECRET` | Signing secret for scenario webhooks. Wins over the shared secret |
| `GROKBOT_WEBHOOK_SIGNING_SECRET` | Shared signing secret used when that workflow's secret is unset |
| `GROKBOT_API_TOKEN` | Bearer token on every bot callback |

There is no `GROKBOT_SCHEDULE_WEBHOOK_URL`. Workflow 2 is the discharge URL only.

**Seed ids.** The seed uses the stable ids exported from `lib/seedIds.ts`: `prov_syn_lee`, `prov_syn_patel` (Dr. Patel), `room_syn_1`..`room_syn_N` (including `room_syn_3`), `pat_syn_alex`, and other `pat_syn_*`. Scenario buttons depend on these.

- **Grok Comp Bot 1** owns the patient side and Workflow 1.
- **Grok Comp Bot 2** owns the staff side and Workflow 2, including scenarios and Clinic Pulse.

One webhook is never handled by both bots. Event `actor` values are `patient`, `staff`, `grok_comp_bot_1`, `grok_comp_bot_2`, or `system`. In the transition tables, "Grok" means the bot that owns that workflow.

Every patient-facing string includes: "This is not a diagnosis. If this is an emergency call 911." `isDiagnosis` is always `false`. The API rejects `true` with `400`.

### Idempotency

Every webhook POST and every bot callback sends:

```http
Idempotency-Key: discharge:pat_syn_alex
Authorization: Bearer <GROKBOT_API_TOKEN>
x-grokbot: discharge
```

`Authorization` is required on callbacks into the app when `GROKBOT_API_TOKEN` is set. Outbound webhooks (app → Grok) send `Idempotency-Key` and do not send the bearer token. `x-grokbot` is `triage`, `discharge`, or `scenario` on callbacks into the app. A missing or wrong bearer token on a callback returns `401`. When `GROKBOT_API_TOKEN` is unset, the app accepts no remote callbacks and uses `lib/` only.

When a signing secret is set, the app serializes the outbound JSON once and sends header `x-grokbot-signature` with value `t=<unix seconds>,v1=<hex>`. The hex is HMAC-SHA256 of the string `t`, a dot, and the raw body, keyed with the secret. The body on the wire is those exact bytes. The per-workflow secret (`GROKBOT_TRIAGE_WEBHOOK_SECRET`, `GROKBOT_DISCHARGE_WEBHOOK_SECRET`, or `GROKBOT_SCENARIO_WEBHOOK_SECRET`) wins. If that one is unset, `GROKBOT_WEBHOOK_SIGNING_SECRET` is used. With no secret set, the POST is unsigned, the same as before. Inbound callbacks that send `x-grokbot-signature` are checked with that same secret. `t` must be within 5 minutes of the server clock. A stale, future, malformed, or mismatched signature is 401. A callback with no signature header still depends only on the bearer token. A non-2xx response or a thrown fetch is not a delivery: the caller runs the matching `lib/` fallback so a patient is not left in `triaging`.

The header value is stored as `IdempotencyRecord.key`. The same value is copied onto `Event.idempotencyKey` when that request writes an event. A second request with a stored key writes nothing and returns the stored status and body with `replayed: true`. The header is authoritative; if the body `idempotency_key` disagrees, return `400`.

```prisma
model IdempotencyRecord {
  key            String   @id
  responseStatus Int
  responseBody   Json
  createdAt      DateTime @default(now())
}
```

Staff actions (start, ack, override, edit, and the rest) do not receive an `Idempotency-Key` header. They mint deterministic keys through `withIdempotency<T>(key, scope, fn)` / `keyFromRequest(req, fallback?)`, for example `visit.started:{patientId}` and `redflag.acknowledged:{patientId}:{flag}`. The same replay rule applies. The event writer takes `idempotencyKey`.

### Local fallback

When a webhook URL is unset, the route calls the matching module and still uses this status machine. The module writes the same rows the callback would have written.

| URL unset | Module |
| --- | --- |
| `GROKBOT_TRIAGE_WEBHOOK_URL` | `maize-urgent-care/lib/triage.ts` |
| `GROKBOT_DISCHARGE_WEBHOOK_URL` | `maize-urgent-care/lib/discharge.ts` |
| `GROKBOT_SCENARIO_WEBHOOK_URL` | `maize-urgent-care/lib/scenario.ts` |

## 1. Data model

One row per check-in, not a long-lived chart. **Visit status is `Patient.status`.** `Visit` does not store a second status. Create `Patient` and `Visit` in one transaction. There is no `staff-meta.json`.

| Sidecar state | Home |
| --- | --- |
| Red-flag ack, who and when | `RedFlagAcknowledgement.acknowledgedBy` and `acknowledgedAt`, one row per flag. Rollup on `Patient.escalateAcknowledgedBy` and `escalateAcknowledgedAt` when every flag for that patient is acknowledged |
| Original ESI kept across an override | `Patient.esiLevelOriginal` (set once, never updated). The current level is `Patient.esiLevel` |
| Event log | `Event` (append-only) |
| Providers | `Provider` |

### Patient

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `name` | String | Synthetic display name |
| `age` | Int, null | |
| `symptoms` | String | |
| `bodyArea` | String, null | `react-body-highlighter` slug: `chest`, `abs`, `knees`, `head`, `neck`, `lower-back`, or another library region |
| `bodyView` | String, null | `front` or `back` |
| `checkInCode` | String, unique | |
| `status` | PatientStatus | The visit status. Default `checked_in` |
| `esiLevel` | Int, null | Current level, 1–5. Staff override writes this |
| `esiLevelOriginal` | Int, null | First level from triage. Never overwritten |
| `esiSource` | `bot`, `staff`, or `fallback` | |
| `esiLabel` | String, null | Plain-language label below |
| `isDiagnosis` | Boolean | Default `false`. Always false |
| `redFlags` | Json | String array. Also copied into `RedFlagAcknowledgement` rows |
| `escalate` | Boolean | True when the patient has any red flag |
| `escalateAcknowledgedAt` | DateTime, null | Set when every flag for this patient has `acknowledgedAt` |
| `escalateAcknowledgedBy` | String, null | Staff name who acknowledged the last open flag |
| `triageReason` | String, null | |
| `recommendedRole` | String, null | `physician` or `app` |
| `waitEstimateMin` | Int, null | |
| `statusPageText` | String, null | Patient status line. Not the after-visit summary |
| `leftReason` | `walked_out`, `no_show`, `cancelled`, `other` | Required when status is `left` |
| `roomId` | String, null | |
| `providerId` | String, null | |
| `arrivedAt` | DateTime | Queue tie-break |
| `createdAt`, `updatedAt` | DateTime | |

`queuePosition` is not stored. The board computes it from the queue rules.

### RedFlagAcknowledgement

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `patientId` | String | |
| `flag` | String | One red-flag phrase |
| `acknowledgedBy` | String, null | Staff name. Null until acknowledged |
| `acknowledgedAt` | DateTime, null | Null until acknowledged |
| `createdAt` | DateTime | |

Unique on `(patientId, flag)`. Call-next reads this table per patient: a row with `acknowledgedAt` null blocks calling that patient and blocks skipping past them (see Queue rules).

### Room

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `name` | String, unique | "Room 2". This is `roomName` on the patient status GET |
| `status` | RoomStatus | Default `available` |
| `downReason` | String, null | |
| `updatedAt` | DateTime | |

The free status is `available`. The clinic brief's word `open` is not a status.

### Provider

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `name` | String | "Dr. Lee (synthetic)" |
| `role` | String | `physician` or `app` |
| `status` | ProviderStatus | Default `available` |
| `lateMinutes` | Int, null | |
| `expectedBackAt` | DateTime, null | |
| `updatedAt` | DateTime | |

### Visit

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `patientId` | String, unique | |
| `avsDraft` | String, null | Hidden from the patient |
| `avsFinal` | String, null | Copied from the draft only on approve |
| `avsApprovedAt` | DateTime, null | |
| `avsApprovedBy` | String, null | Staff name |
| `dischargeInstructions` | String, null | Drafted by Grok. Shown to the patient only as part of the approved summary |
| `followUpSuggestedAt` | DateTime, null | Draft. Not a booking |
| `followUpBookedAt` | DateTime, null | Set only when staff approve `book_followup` |
| `gettingWorse` | Boolean | Default false. Set when a follow-up reply says so |
| `completedAt` | DateTime, null | |
| `createdAt`, `updatedAt` | DateTime | |

### Task

A task is a staff decision. Grok inserts it and the app does not apply the underlying change until staff approve. Tasks are not clinical notes and not messages.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `type` | TaskType | See Tasks and messages |
| `status` | TaskStatus | Default `pending` |
| `requiresApproval` | Boolean | Default `true` |
| `title` | String | Clinic Pulse "issue" fallback |
| `rationale` | String | "Why it matters" |
| `recommendedAction` | String | |
| `expectedBenefit` | String | |
| `payload` | Json | Ids and the proposed change |
| `patientId` | String, null | |
| `createdBy` | Actor | |
| `decidedBy` | String, null | Staff name |
| `decisionNote` | String, null | |
| `decidedAt` | DateTime, null | |
| `createdAt` | DateTime | |

### Event

Append-only. No updates and no deletes.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `type` | String | Dotted name from the event list |
| `actor` | Actor | |
| `patientId` | String, null | |
| `roomId` | String, null | |
| `providerId` | String, null | |
| `taskId` | String, null | |
| `idempotencyKey` | String, unique | Same value as the `Idempotency-Key` header |
| `payload` | Json | Required keys are in the event table |
| `occurredAt` | DateTime | |

### Message

A message is one communication with the patient, or one reply from the patient. The live status line is `Patient.statusPageText`, not a message. A message that changes care stays `pending_approval` until its task is approved.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | String, cuid | |
| `patientId` | String | |
| `direction` | `outbound` or `inbound` | |
| `channel` | `in_app` | Demo channel. No SMS and no email |
| `body` | String | |
| `changesCare` | Boolean | Default false |
| `taskId` | String, null | Set when `changesCare` is true |
| `status` | `draft`, `pending_approval`, `sent`, `failed` | |
| `sentAt` | DateTime, null | |
| `createdAt` | DateTime | |

```prisma
model Patient {
  id                     String        @id @default(cuid())
  name                   String
  age                    Int?
  symptoms               String
  bodyArea               String?
  bodyView               String?
  checkInCode            String        @unique
  status                 PatientStatus @default(checked_in)
  esiLevel               Int?
  esiLevelOriginal       Int?
  esiSource              EsiSource?
  esiLabel               String?
  isDiagnosis            Boolean       @default(false)
  redFlags               Json
  escalate               Boolean       @default(false)
  escalateAcknowledgedAt DateTime?
  escalateAcknowledgedBy String?
  triageReason           String?
  recommendedRole        String?
  waitEstimateMin        Int?
  statusPageText         String?
  leftReason             LeftReason?
  roomId                 String?
  providerId             String?
  arrivedAt              DateTime      @default(now())
  createdAt              DateTime      @default(now())
  updatedAt              DateTime      @updatedAt
  room                   Room?         @relation(fields: [roomId], references: [id])
  provider               Provider?     @relation(fields: [providerId], references: [id])
  visit                  Visit?
  redFlagAcks            RedFlagAcknowledgement[]
  tasks                  Task[]
  events                 Event[]
  messages               Message[]
}

model RedFlagAcknowledgement {
  id             String    @id @default(cuid())
  patientId      String
  patient        Patient   @relation(fields: [patientId], references: [id])
  flag           String
  acknowledgedBy String?
  acknowledgedAt DateTime?
  createdAt      DateTime  @default(now())

  @@unique([patientId, flag])
}

model Room {
  id         String     @id @default(cuid())
  name       String     @unique
  status     RoomStatus @default(available)
  downReason String?
  patients   Patient[]
  updatedAt  DateTime   @updatedAt
}

model Provider {
  id             String         @id @default(cuid())
  name           String
  role           String
  status         ProviderStatus @default(available)
  lateMinutes    Int?
  expectedBackAt DateTime?
  patients       Patient[]
  updatedAt      DateTime       @updatedAt
}

model Visit {
  id                    String    @id @default(cuid())
  patientId             String    @unique
  patient               Patient   @relation(fields: [patientId], references: [id])
  avsDraft              String?
  avsFinal              String?
  avsApprovedAt         DateTime?
  avsApprovedBy         String?
  dischargeInstructions String?
  followUpSuggestedAt   DateTime?
  followUpBookedAt      DateTime?
  gettingWorse          Boolean   @default(false)
  completedAt           DateTime?
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt
}

model Task {
  id                String     @id @default(cuid())
  type              TaskType
  status            TaskStatus @default(pending)
  requiresApproval  Boolean    @default(true)
  title             String
  rationale         String
  recommendedAction String
  expectedBenefit   String
  payload           Json
  patientId         String?
  patient           Patient?   @relation(fields: [patientId], references: [id])
  createdBy         Actor
  decidedBy         String?
  decisionNote      String?
  decidedAt         DateTime?
  createdAt         DateTime   @default(now())
}

model Event {
  id             String   @id @default(cuid())
  type           String
  actor          Actor
  patientId      String?
  patient        Patient? @relation(fields: [patientId], references: [id])
  roomId         String?
  providerId     String?
  taskId         String?
  idempotencyKey String   @unique
  payload        Json
  occurredAt     DateTime @default(now())
}

model Message {
  id          String        @id @default(cuid())
  patientId   String
  patient     Patient       @relation(fields: [patientId], references: [id])
  direction   MsgDirection
  channel     MsgChannel
  body        String
  changesCare Boolean       @default(false)
  taskId      String?
  status      MessageStatus @default(draft)
  sentAt      DateTime?
  createdAt   DateTime      @default(now())
}
```

## 2. Status strings and transitions

Illegal transitions return `409` with an error body and write nothing. A repeat of the current status with a new idempotency key is still `409`. A repeat with a stored idempotency key is the stored response.

`completed` and `left` are terminal.

### Patients and visits

`checked_in`, `triaging`, `waiting`, `called`, `in_progress`, `completed`, `escalated`, `left`.

No other patient or visit status exists. Retired names: `triaged`, `roomed`, `in_visit`, `with_provider`, `discharged`, `left_without_being_seen`, `no_show`, `cancelled`. A no-show is `left` with `leftReason` `no_show`.

| From | To | Who |
| --- | --- | --- |
| `checked_in` | `triaging` | system, in the check-in request, before the triage webhook |
| `triaging` | `waiting` | Grok (Bot 1 or `lib/triage.ts`), when there is no red flag |
| `triaging` | `escalated` | Grok (Bot 1 or `lib/triage.ts`), when a red flag is present |
| `waiting` | `called` | staff, via call-next, and only when the ack gate and the room check pass |
| `escalated` | `called` | staff, via call-next, under the same gate |
| `called` | `in_progress` | staff, Start |
| `in_progress` | `completed` | staff, Complete. This fires Workflow 2 |
| `checked_in`, `triaging`, `waiting`, `called`, `escalated`, `in_progress` | `left` | staff, Mark left or the no-show button |

Grok must not set `called`. Grok may recommend who to call. The recommendation is text on Clinic Pulse and is not applied.

| `esiLevel` | `esiLabel` |
| --- | --- |
| 1 | Immediate — you'll be seen right away |
| 2 | Very soon |
| 3 | Soon |
| 4 | Please have a seat |
| 5 | Standard visit |

### Rooms

`available`, `occupied`, `cleaning`, `down`.

| From | To | Who |
| --- | --- | --- |
| `available` | `occupied` | staff, call-next |
| `occupied` | `cleaning` | Grok, in the discharge handler; or staff, on no-show or Mark left |
| `cleaning` | `available` | Grok, in that same discharge handler after `cleaning`; or staff, on no-show or Mark left after that cleaning step, and on `PATCH /api/rooms/:id` |
| `available`, `occupied`, `cleaning` | `down` | staff, "Room 3 down" |
| `down` | `available` | staff |

Mark left uses the same room path as no-show: `occupied` → `cleaning` → `available`.

### Providers

`available`, `with_patient`, `late`, `off`.

`available` on a provider is not `available` on a room. They are different enums.

| From | To | Who |
| --- | --- | --- |
| `available` | `with_patient` | staff, call-next |
| `with_patient` | `available` | system, when staff complete the visit, on no-show, or on Mark left, unless the provider is `late` or `off` |
| `available`, `with_patient` | `late` | staff, "Dr. Lee 30 min late" |
| `late` | `available` | staff |
| `available`, `with_patient`, `late` | `off` | staff |
| `off` | `available` | staff |

On no-show and on Mark left, the provider goes `with_patient` → `available`, unless the provider is `late` or `off`.

A `late` provider stays the assigned clinician until staff approve `reassign_provider`.

### Tasks

`pending`, `approved`, `rejected`, `cancelled`.

| From | To | Who |
| --- | --- | --- |
| (new) | `pending` | Grok, or system when the fallback creates the task |
| `pending` | `approved` | staff |
| `pending` | `rejected` | staff |
| `pending` | `cancelled` | staff |

Task types: `publish_avs`, `book_followup`, `reassign_provider`, `cancel_visit`, `reschedule_followup`, `escalate_beyond_notify`, `send_care_message`.

## 3. Event log

Required types, in the life of a visit:

| `type` | Required `payload` | When |
| --- | --- | --- |
| `triage.written` | `esi_level`, `esi_label`, `is_diagnosis`, `red_flags`, `escalate`, `from_status`, `to_status` | Bot 1 sets `waiting` or `escalated`. Also sets `esiLevelOriginal` if it is null |
| `esi.overridden` | `original`, `new` | Staff change `esiLevel`. `original` is `esiLevelOriginal`. `new` is the level just saved. `esiLevelOriginal` does not change |
| `redflag.acknowledged` | `flag`, `acknowledged_by`, `acknowledged_at` | Staff ack one flag |
| `patient.called` | `room_id`, `room_name`, `provider_id` | Staff call-next sets `called` |
| `visit.started` | `room_name` | Staff Start |
| `visit.completed` | `room_id` | Staff Complete. Room is still `occupied` at this moment |
| `avs.drafted` | `avs_draft` | Discharge handler saves the draft |
| `avs.edited` | `avs_draft` | Staff edit the draft before approval |
| `avs.approved` | `avs_final` | Staff approve `publish_avs` |
| `followup.booked` | `follow_up_booked_at` | Staff approve `book_followup` |
| `patient.left` | `left_reason` | Status becomes `left` |
| `provider.late` | `late_minutes`, `expected_back_at`, `issue`, `why_it_matters`, `recommended_action`, `expected_benefit` | "Dr. Lee 30 min late" |
| `room.down` | `reason`, `issue`, `why_it_matters`, `recommended_action`, `expected_benefit` | "Room 3 down" |
| `patient.no_show` | `left_reason` (`no_show`), `patient_id`, `issue`, `why_it_matters`, `recommended_action`, `expected_benefit` | "Patient no-show". Also write `patient.left` |

Also written when that thing happens. Same envelope and the same append-only rule:

| `type` | Required `payload` | When |
| --- | --- | --- |
| `patient.checked_in` | `check_in_code`, `body_area`, `symptoms` | Submit. Retired alias `visit.created` is not written |
| `patient.escalated` | `red_flags`, `esi_level` | Same request as a red-flag `triage.written` |
| `patient.status_page_updated` | `status_page_text` | Status line changes |
| `room.occupied` | `patient_id` | Call-next |
| `room.cleaning` | `patient_id` | First room step of discharge |
| `room.available` | `from_status` | Second room step of discharge. Retired name `room.open` is not written |
| `provider.available` | `from_status` | Provider becomes free |
| `followup.suggested` | `suggested_at` | Draft slot. Does not book it |
| `followup.sent` | `message_id`, `changes_care` | Non-care-changing check-in |
| `followup.reply` | `getting_worse`, `body` | Patient reply |
| `patient.message_sent` | `message_id`, `body`, `urgent_phrases`, `location_id` | Patient sends a message from the visit page |
| `staff.message_sent` | `message_id`, `body`, `location_id` | Staff reply to the patient |
| `task.created` | `task_type`, `requires_approval` | |
| `task.approved` | `task_type` | |
| `task.rejected` | `task_type` | |

Retired event names that must not be written: `patient.triaged`, `patient.started`, `patient.completed`, `patient.roomed`, `patient.discharged`, `clinic.call_next`, `room.open`, `visit.created`.

Envelope:

```json
{
  "id": "evt_syn_1001",
  "type": "triage.written",
  "occurred_at": "2026-12-02T14:06:00-05:00",
  "actor": "grok_comp_bot_1",
  "patient_id": "pat_syn_alex",
  "room_id": null,
  "provider_id": null,
  "task_id": null,
  "idempotency_key": "triage.written:pat_syn_alex:escalated",
  "payload": {
    "esi_level": 2,
    "esi_label": "Very soon",
    "is_diagnosis": false,
    "red_flags": ["exertional chest pain"],
    "escalate": true,
    "from_status": "triaging",
    "to_status": "escalated"
  }
}
```

Staff override:

```json
{
  "type": "esi.overridden",
  "actor": "staff",
  "patient_id": "pat_syn_alex",
  "payload": { "original": 2, "new": 4 }
}
```

## 4. Workflow 1 — check-in / triage

Owner: Grok Comp Bot 1. URL: `GROKBOT_TRIAGE_WEBHOOK_URL`. Fallback: `maize-urgent-care/lib/triage.ts`.

On submit the app stores the patient at `checked_in`, writes `patient.checked_in`, sets `triaging`, then POSTs. `callback_url` is `${APP_BASE_URL}/api/patients/pat_syn_alex`.

```http
POST $GROKBOT_TRIAGE_WEBHOOK_URL
Idempotency-Key: patient.checked_in:pat_syn_alex
```

```json
{
  "event": "patient.checked_in",
  "idempotency_key": "patient.checked_in:pat_syn_alex",
  "occurred_at": "2026-12-02T14:05:00-05:00",
  "callback_url": "https://maize-urgent-care.example/api/patients/pat_syn_alex",
  "patient": {
    "id": "pat_syn_alex",
    "name": "Alex Rivera (synthetic)",
    "age": 34,
    "check_in_code": "MAIZE-1042",
    "symptoms": "Chest tightness walking up stairs since this morning",
    "body_area": "chest",
    "body_view": "front",
    "status": "triaging",
    "arrived_at": "2026-12-02T14:05:00-05:00"
  }
}
```

Callback: `PATCH ${callback_url}`

```http
Idempotency-Key: triage.written:pat_syn_alex:escalated
Authorization: Bearer <GROKBOT_API_TOKEN>
x-grokbot: triage
```

Red flag:

```json
{
  "idempotency_key": "triage.written:pat_syn_alex:escalated",
  "status": "escalated",
  "esi_level": 2,
  "esi_source": "bot",
  "esi_label": "Very soon",
  "is_diagnosis": false,
  "red_flags": ["exertional chest pain"],
  "escalate": true,
  "triage_reason": "Exertional chest pain should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.",
  "recommended_role": "physician",
  "wait_estimate_min": 10,
  "status_page_text": "Very soon. A clinician will review this promptly. This is not a diagnosis. If this is an emergency call 911."
}
```

No red flag uses `"status": "waiting"`, `"esi_level": 3`, `"esi_label": "Soon"`, `"red_flags": []`, `"escalate": false`. Fallback uses `"esi_source": "fallback"` and the same shape.

The handler writes `triage.written`, sets `esiLevelOriginal` only when it is null, and inserts one `RedFlagAcknowledgement` per flag with both ack fields null. It does not publish an after-visit summary and it does not call the next patient.

`200`:

```json
{
  "patient_id": "pat_syn_alex",
  "status": "escalated",
  "applied": true,
  "replayed": false
}
```

Red-flag phrases for `lib/triage.ts`: exertional chest pain, trouble breathing, sudden face or arm weakness, severe bleeding, fainting, and suicidal language. The bot does not tell the patient to go home.

## 5. Workflow 2 — discharge / close

Owner: Grok Comp Bot 2. URL: `GROKBOT_DISCHARGE_WEBHOOK_URL`. Fallback: `maize-urgent-care/lib/discharge.ts`.

This webhook is visit-completed / discharge. It is not call-next. Calling the next patient is a staff action (see Queue rules). Grok may only recommend it.

Staff Complete sets `completed`, sets `completedAt`, writes `visit.completed`, and if the provider is `with_patient` sets them `available`. The room stays `occupied` until the discharge handler runs. Then the app POSTs.

```http
POST $GROKBOT_DISCHARGE_WEBHOOK_URL
Idempotency-Key: visit.completed:pat_syn_alex
```

```json
{
  "event": "visit.completed",
  "idempotency_key": "visit.completed:pat_syn_alex",
  "occurred_at": "2026-12-02T15:10:00-05:00",
  "callback_url": "https://maize-urgent-care.example/api/patients/pat_syn_alex/discharge",
  "patient": {
    "id": "pat_syn_alex",
    "name": "Alex Rivera (synthetic)",
    "age": 34,
    "status": "completed",
    "esi_level": 2,
    "esi_level_original": 2,
    "symptoms": "Chest tightness walking up stairs since this morning",
    "body_area": "chest",
    "triage_reason": "Exertional chest pain should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.",
    "room": { "id": "room_syn_2", "name": "Room 2", "status": "occupied" },
    "provider": { "id": "prov_syn_lee", "name": "Dr. Lee (synthetic)", "status": "available" }
  }
}
```

Callback: `PATCH ${callback_url}`

```http
Idempotency-Key: discharge:pat_syn_alex
Authorization: Bearer <GROKBOT_API_TOKEN>
x-grokbot: discharge
```

```json
{
  "idempotency_key": "discharge:pat_syn_alex",
  "avs_draft": "You were seen for chest tightness that started on the stairs. Rest today. Come back or call 911 if breathing becomes hard or the pain gets worse. This is not a diagnosis.",
  "discharge_instructions": "Rest today. Return if symptoms worsen.",
  "status_page_text": "Your visit is finished. A summary will appear here after the clinic reviews it.",
  "room_id": "room_syn_2",
  "room_status_after": "available",
  "call_next_recommendation": {
    "apply": false,
    "reason": "After red flags are acknowledged, call the waiting patient with the lowest ESI, then the earliest arrival."
  },
  "follow_up_suggestion": {
    "suggested_at": "2026-12-03T10:00:00-05:00",
    "reason": "Check whether the tightness has eased."
  },
  "tasks": [
    {
      "type": "publish_avs",
      "requires_approval": true,
      "title": "Publish after-visit summary",
      "rationale": "The patient must not see the summary until staff approve or edit it.",
      "recommended_action": "Approve the draft, or edit it, then publish.",
      "expected_benefit": "The patient leaves with plain-language instructions.",
      "payload": { "patient_id": "pat_syn_alex" }
    },
    {
      "type": "book_followup",
      "requires_approval": true,
      "title": "Book follow-up",
      "rationale": "A slot was suggested. Booking it is a staff decision.",
      "recommended_action": "Book 2026-12-03 10:00 ET, or reject.",
      "expected_benefit": "Someone checks on Alex Rivera tomorrow morning.",
      "payload": {
        "patient_id": "pat_syn_alex",
        "suggested_at": "2026-12-03T10:00:00-05:00"
      }
    }
  ]
}
```

The handler, in order:

1. Saves `avsDraft` and `dischargeInstructions`. Writes `avs.drafted` and `followup.suggested`. Does not set `avsFinal`.
2. Sets that room to `cleaning`, writes `room.cleaning`, then sets it to `available`, writes `room.available`, and clears `Patient.roomId`. Final room status is `available`. Skips both room steps when `room_id` is null.
3. Inserts the tasks. Does not book the follow-up.
4. Ignores `call_next_recommendation.apply`. It stores the reason for Clinic Pulse and does not change any patient to `called`.

`200`:

```json
{
  "patient_id": "pat_syn_alex",
  "status": "completed",
  "room_status": "available",
  "avs_draft_saved": true,
  "avs_visible_to_patient": false,
  "task_ids": ["task_syn_avs", "task_syn_followup"],
  "replayed": false
}
```

A stored `Idempotency-Key` returns that same body and does not turn the room over twice.

### Follow-up reply (same workflow, later)

The patient reply is `POST /api/patients/:id/follow-up-reply` (shared route). The app stores the inbound `Message`, then POSTs `GROKBOT_DISCHARGE_WEBHOOK_URL` with `event` `followup.reply`. When that URL is unset, `lib/discharge.ts` applies the flag itself.

```json
{
  "event": "followup.reply",
  "idempotency_key": "followup.reply:pat_syn_alex:worse",
  "callback_url": "https://maize-urgent-care.example/api/patients/pat_syn_alex/discharge",
  "patient_id": "pat_syn_alex",
  "getting_worse": true,
  "body": "The tightness is worse when I climb stairs tonight. (synthetic)"
}
```

`occurred_at` is not required on `followup.reply`. The inbound idempotency key is `followup.reply:{patient_id}:worse` or `followup.reply:{patient_id}:same`. The unsuffixed example `followup.reply:pat_syn_alex` is the worse reply before that suffix. The effect callback uses a different key, `followup.effect:{patient_id}:worse` or `:same`, so it is not a replay of the inbound post. The callback JSON, the `escalate_beyond_notify` payload, and where `call_next_recommendation.reason` is stored are frozen in [docs/api-contract.md](docs/api-contract.md).

The callback, or the fallback, sets `Visit.gettingWorse` to true and writes `followup.reply`. If the next outbound message would change care, it inserts `escalate_beyond_notify` and does not send that message. A reply of "about the same" sets nothing else. Neither path turns the room over or drafts a new after-visit summary.

## 6. Autonomy

| Grok may do on its own | Staff must approve |
| --- | --- |
| Set ESI, label, rationale, wait estimate, and `esiSource`. Set `esiLevelOriginal` once. Keep `isDiagnosis` false | — |
| Set status to `waiting` or `escalated`, and create unacknowledged `RedFlagAcknowledgement` rows | Escalate beyond notifying (tell the patient to leave, contact emergency services for them, or otherwise change care). Task `escalate_beyond_notify` |
| Rewrite `statusPageText` | A message with `changesCare` true. Task `send_care_message` |
| Recommend who to call next, as text only | Calling the next patient. **Per-patient gate in Queue rules:** staff cannot skip an unacknowledged red-flag patient, and that patient is not called until the flag is acknowledged. Grok cannot clear the block and cannot set `called` |
| On discharge, save the AVS draft and instructions, set the room `cleaning` then `available`, and draft a follow-up slot | Publish the summary (`publish_avs`). Book, cancel, or reschedule (`book_followup`, `cancel_visit`, `reschedule_followup`) |
| Send a follow-up check-in that only asks how they are (`changesCare` false) | — |
| On a worse reply, set `gettingWorse` | Any further outreach that changes care |
| On a scenario callback, update status-page text and fill Clinic Pulse | Reassign a provider (`reassign_provider`) or any scenario step that changes who sees the patient |

Call-next uses the per-patient red-flag gate in Queue rules. Grok's recommendation does not lift that gate. Bots do not call approve, reject, or call-next. A bearer token on those routes returns `403`.

## 7. Queue rules

Board order, top to bottom:

1. Patients with any unacknowledged red flag.
2. Patients with red flags that are all acknowledged.
3. Everyone else.

Inside each group: `esiLevel` ascending (1 first; null last), then `arrivedAt` ascending. The pin is visual. Call-next does not use it.

`POST /api/rooms/call-next` is staff only. It ranks patients whose status is `waiting` or `escalated` by `esiLevel` ascending (1 first; null last), then `arrivedAt` ascending, then the `available` room with the lowest name, then a provider whose status is `available`. A provider already assigned to that patient stays assigned when their status is `available` or `late`. If no such provider exists, return `409` with `{ "error": "no_provider_available", "message": "No provider is available. Call next was not applied." }` and write nothing.

Before it changes any row:

- The patient who would be called is the first in that rank with no unacknowledged red flag. If an unacknowledged red-flag patient ranks above that patient, return `409` and write nothing. Staff cannot skip past them. Patients who rank above every unacknowledged red-flag patient can still be called. An unacknowledged red-flag patient is never called until someone acknowledges the flag. `blockingPatientIds` lists the unacknowledged red-flag patients who rank above the one who would be called. When every ranked patient has an unacknowledged flag, the list is all of them.

```json
{
  "error": "red_flags_unacknowledged",
  "message": "An unacknowledged red-flag patient ranks above the patient who would be called next. Staff cannot skip past them. Call next was not applied.",
  "blockingPatientIds": ["pat_syn_alex"]
}
```

- If no room is `available`, return `409` and write nothing. This is never a `200` and never an empty success.

```json
{
  "error": "no_room_available",
  "message": "No room is available. Call next was not applied."
}
```

A successful call sets the patient to `called`, the room to `occupied`, the provider to `with_patient`, and writes `patient.called` and `room.occupied`. The response includes `roomId` and `roomName`.

### GET /api/staff/board

Live board for `/staff`. CamelCase JSON. Writes nothing. `queuePosition` is computed here and is not stored.

The list is patients whose status is `checked_in`, `triaging`, `waiting`, `called`, `in_progress`, or `escalated`. `completed` and `left` are terminal and are left off this list. Order is the board order above. `queueGroup` is `unacknowledged_red_flag`, `acknowledged_red_flag`, or `standard`. A red flag counts as unacknowledged when its `RedFlagAcknowledgement.acknowledgedAt` is null, or when `redFlags` contains a phrase with no acknowledged row. Timestamps are ISO-8601 UTC. `disclaimer` is the patient-facing line.

`GET /api/staff/patients/:id` returns that same patient object for any status, including a terminal visit, plus the visit's events. `queuePosition` is null when that patient is not on the live board.

```json
{
  "generatedAt": "2026-12-02T19:12:00.000Z",
  "disclaimer": "This is not a diagnosis. If this is an emergency call 911.",
  "patients": [
    {
      "queuePosition": 1,
      "queueGroup": "unacknowledged_red_flag",
      "id": "pat_syn_alex",
      "visitId": "visit_syn_alex",
      "name": "Alex Rivera (synthetic)",
      "age": 34,
      "checkInCode": "MAIZE-1042",
      "symptoms": "Chest tightness walking up stairs since this morning",
      "bodyArea": "chest",
      "bodyView": "front",
      "status": "escalated",
      "arrivedAt": "2026-12-02T19:00:00.000Z",
      "esiLevel": 2,
      "esiLevelOriginal": 2,
      "esiLabel": "Very soon",
      "esiSource": "fallback",
      "triageReason": "Exertional chest pain should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.",
      "waitEstimateMin": 10,
      "recommendedRole": "physician",
      "statusPageText": "Very soon. A clinician will review this promptly. This is not a diagnosis. If this is an emergency call 911.",
      "escalate": true,
      "redFlags": ["exertional chest pain"],
      "redFlagAcks": [
        {
          "flag": "exertional chest pain",
          "acknowledgedBy": null,
          "acknowledgedAt": null
        }
      ],
      "unacknowledgedRedFlags": ["exertional chest pain"],
      "roomId": null,
      "roomName": null,
      "providerId": null,
      "providerName": null
    }
  ]
}
```

The example is one pinned row. The seed's four waiting patients have empty `redFlags` and `queueGroup` `standard`.

## 8. Patient status GET and the after-visit summary

`GET /api/patients/:id` always includes `roomId` and `roomName`. Both are JSON null when the patient has no room. `roomName` is `Room.name`.

`avs` is null until `avsApprovedAt` is set. The draft is omitted on this route.

Called, summary not approved:

```json
{
  "id": "pat_syn_alex",
  "name": "Alex Rivera (synthetic)",
  "status": "called",
  "esiLevel": 2,
  "esiLabel": "Very soon",
  "statusPageText": "Go to Room 2. This is not a diagnosis. If this is an emergency call 911.",
  "roomId": "room_syn_2",
  "roomName": "Room 2",
  "avs": null,
  "disclaimer": "This is not a diagnosis. If this is an emergency call 911."
}
```

Waiting, no room yet: `"roomId": null, "roomName": null`.

After `publish_avs` is approved, `avs` is `avsFinal` and the status line may say the summary is ready. Staff read the draft on `GET /api/visits/:id`, which includes `avsDraft`, `avsFinal`, and `avsApprovedAt`.

## 9. API route map

| Method and path | Owner | What it does |
| --- | --- | --- |
| `POST /api/patients` | Bot 1 | Check-in. Fires Workflow 1 or `lib/triage.ts` |
| `GET /api/patients/:id` | Bot 1 | Patient status. `roomId`, `roomName`, `avs` only after approval |
| `PATCH /api/patients/:id` | Bot 1 | Triage callback. Bearer + `Idempotency-Key` |
| `GET /api/patients` | shared | List. Patient app uses "my visits"; staff board may call it. Writes nothing |
| `POST /api/patients/:id/follow-up-reply` | shared | Patient sends a reply. Bot 1 owns the route; Bot 2's discharge URL or `lib/discharge.ts` flags `gettingWorse` |
| `GET /api/staff/board` | Bot 2 | Live board in queue order, with unacked flags |
| `GET /api/staff/pulse` | Bot 2 | Clinic Pulse read model |
| `POST /api/staff/patients/:id/acknowledge-red-flag` | Bot 2 | Body `{ "flag", "acknowledgedBy" }`. Writes `redflag.acknowledged` |
| `POST /api/staff/patients/:id/override-esi` | Bot 2 | Body `{ "esiLevel" }`. Writes `esi.overridden` with `original` and `new` |
| `POST /api/rooms/call-next` | Bot 2 | Staff only. Queue rules. `409` bodies above. Bearer from Grok is `403` |
| `POST /api/staff/patients/:id/start` | Bot 2 | `called` → `in_progress`. Event `visit.started` |
| `POST /api/staff/patients/:id/complete` | Bot 2 | `in_progress` → `completed`, then Workflow 2 or `lib/discharge.ts` |
| `POST /api/staff/patients/:id/left` | Bot 2 | Sets `left` and `leftReason`. Same room and provider cleanup as no-show. Does not fire Workflow 2 |
| `GET /api/rooms` | Bot 2 | List rooms |
| `POST /api/rooms` | Bot 2 | Add a room |
| `PATCH /api/rooms/:id` | Bot 2 | Staff room status. `cleaning` → `available` here is a manual repair, not call-next |
| `GET /api/visits/:id` | Bot 2 | Staff visit. Includes `avsDraft` before approval |
| `PATCH /api/visits/:id` | Bot 2 | Staff edit of `avsDraft`. Event `avs.edited` |
| `PATCH /api/patients/:id/discharge` | Bot 2 | Workflow 2 callback. Bearer + `Idempotency-Key` |
| `POST /api/tasks/:id/approve` | Bot 2 | Staff only. Applies the task |
| `POST /api/tasks/:id/reject` | Bot 2 | Staff only. Applies nothing else |
| `POST /api/staff/scenarios/provider-late` | Bot 2 | "Dr. Lee 30 min late" |
| `POST /api/staff/scenarios/room-down` | Bot 2 | "Room 3 down" |
| `POST /api/staff/scenarios/no-show` | Bot 2 | "Patient no-show" |
| `POST /api/clinic/scenario-result` | Bot 2 | Scenario callback. Bearer + `Idempotency-Key` |

Approve on `publish_avs` copies `avsDraft` to `avsFinal`, sets `avsApprovedAt` and `avsApprovedBy`, and writes `avs.approved`. Approve on `book_followup` sets `followUpBookedAt` and writes `followup.booked`. Approve on `reassign_provider` changes `providerId`. Reject writes `task.rejected` and changes nothing else. A second approve with the same stored key returns `replayed: true`.

```json
{ "note": "Approved by front desk (synthetic)." }
```

```json
{
  "task_id": "task_syn_avs",
  "status": "approved",
  "applied": "avs_final_published",
  "replayed": false
}
```

## 10. Tasks, messages, and the demo path

### Tasks

| Type | What approving it does | Demo path |
| --- | --- | --- |
| `publish_avs` | Shows `avsFinal` on `GET /api/patients/:id` | Yes |
| `book_followup` | Sets `followUpBookedAt` | Yes |
| `reassign_provider` | Changes `providerId` | Yes, from "Dr. Lee 30 min late" |
| `escalate_beyond_notify` | Allows a care-changing next step after a worse reply | Yes, the task is created; the demo can reject it |
| `send_care_message` | Sends a `changesCare` message | No. Do not put a button on the demo for this type |
| `cancel_visit` | Sets `left` with `leftReason` `cancelled` | No |
| `reschedule_followup` | Replaces `followUpBookedAt` | No |

### Messages

| Kind | What it represents | Demo path |
| --- | --- | --- |
| `Patient.statusPageText` | The live status line (place in line, wait, room name). Not a `Message` row | Yes |
| Outbound `Message`, `changesCare` false | Follow-up check-in that only asks how they are | Yes |
| Inbound `Message` | The patient's follow-up reply, including "getting worse" | Yes |
| Outbound `Message`, `changesCare` true | A message that changes care. Stays `pending_approval` until `send_care_message` is approved | No |

## Scenario panel and Clinic Pulse

Each button writes state, appends its event, and POSTs `GROKBOT_SCENARIO_WEBHOOK_URL` with `Idempotency-Key`. When that URL is unset, `lib/scenario.ts` fills Clinic Pulse from the event payload. The callback is `POST /api/clinic/scenario-result` with bearer auth. It may update status-page text and insert tasks. It must not set a patient to `called`.

| Button | State it writes |
| --- | --- |
| Dr. Lee 30 min late | Provider `prov_syn_lee`: `late`, `lateMinutes` 30, `expectedBackAt` now + 30 minutes. Event `provider.late` |
| Room 3 down | Room `room_syn_3`: `down`, `downReason` set. Event `room.down` |
| Patient no-show | Target patient `left` with `leftReason` `no_show`. Staff set an `occupied` room to `cleaning` and then `available` in this same request. Events `patient.no_show`, `patient.left`, `room.cleaning`, and `room.available` |

Scenario POST for "Dr. Lee 30 min late":

```json
{
  "event": "provider.late",
  "idempotency_key": "provider.late:prov_syn_lee:30",
  "occurred_at": "2026-12-02T14:40:00-05:00",
  "callback_url": "https://maize-urgent-care.example/api/clinic/scenario-result",
  "issue": "Dr. Lee (synthetic) is 30 minutes late",
  "why_it_matters": "Alex Rivera (synthetic) is waiting on that provider.",
  "recommended_action": "Move Alex Rivera (synthetic) to Dr. Patel (synthetic), or keep Dr. Lee.",
  "expected_benefit": "About 30 minutes less wait if Patel is available.",
  "provider": {
    "id": "prov_syn_lee",
    "name": "Dr. Lee (synthetic)",
    "status": "late",
    "late_minutes": 30,
    "expected_back_at": "2026-12-02T15:10:00-05:00"
  },
  "affected_patient_ids": ["pat_syn_alex"]
}
```

The Dr. Lee late scenario inserts a pending `reassign_provider` task.

`room.down` and `patient.no_show` keep the same pulse fields (`issue`, `why_it_matters`, `recommended_action`, `expected_benefit`) plus a room or patient object.

Scenario POST for "Room 3 down":

```json
{
  "event": "room.down",
  "idempotency_key": "room.down:room_syn_3",
  "occurred_at": "2026-12-02T14:41:00-05:00",
  "callback_url": "https://maize-urgent-care.example/api/clinic/scenario-result",
  "issue": "Room 3 is down",
  "why_it_matters": "That room cannot take the next patient until it is available again.",
  "recommended_action": "Call the next patient into another available room with the same provider.",
  "expected_benefit": "The queue keeps moving while Room 3 is out.",
  "room": {
    "id": "room_syn_3",
    "name": "Room 3",
    "status": "down",
    "down_reason": "Exam light failed (synthetic demo)"
  }
}
```

`down_reason` is `Room.downReason`. The `room.down` event payload `reason` is that same string.

Scenario POST for "Patient no-show":

```json
{
  "event": "patient.no_show",
  "idempotency_key": "patient.no_show:pat_syn_alex",
  "occurred_at": "2026-12-02T14:50:00-05:00",
  "callback_url": "https://maize-urgent-care.example/api/clinic/scenario-result",
  "issue": "Alex Rivera (synthetic) did not arrive when called",
  "why_it_matters": "Room 2 was held, and the next patient is still waiting.",
  "recommended_action": "Call the next waiting patient into the free room.",
  "expected_benefit": "The room is free for the next patient.",
  "patient": {
    "id": "pat_syn_alex",
    "name": "Alex Rivera (synthetic)",
    "status": "left",
    "left_reason": "no_show"
  }
}
```

Clinic Pulse is a read model over the newest relevant scenario event and its pending task. It reads `Provider.status` and `lateMinutes`, `Room.status`, `Patient.status` and `leftReason`, `RedFlagAcknowledgement`, and `Task.status`.

| Pulse field | Read from |
| --- | --- |
| Issue | `Event.payload.issue`, else `Task.title` |
| Why it matters | `Event.payload.why_it_matters`, else `Task.rationale` |
| Recommended action | `Task.recommendedAction`, else `Event.payload.recommended_action` |
| Approval needed | `Task.requiresApproval`. False when there is no task |
| Expected benefit | `Task.expectedBenefit`, else `Event.payload.expected_benefit` |

An approved or rejected task drops off the pulse. Rejecting a reassignment does not set the provider back to `available`. A scenario with no pending task drops off the pulse when it resolves (for example, staff set a `down` room back to `available`).

Synthetic pulse after "Dr. Lee 30 min late":

| Field | Value |
| --- | --- |
| Issue | Dr. Lee (synthetic) is 30 minutes late |
| Why it matters | Alex Rivera (synthetic) is waiting on that provider |
| Recommended action | Move Alex Rivera (synthetic) to Dr. Patel (synthetic), or keep Dr. Lee |
| Approval needed | true |
| Expected benefit | About 30 minutes less wait if Patel is available |
