# Maize Urgent Care — shared contract

This file is the single source of truth for Nathan, his teammate, and both Grok Bots. Build the patient app, the `/staff` app, and both bot routines against it.

Product narrative, screens, and the unit-economics sketch stay in [`context/ideas/clinic-front-desk.md`](../context/ideas/clinic-front-desk.md). The shared stack, webhook rules, and two-bot split stay in [`context/architecture.md`](../context/architecture.md) (both on PR #1, branch `cursor/add-project-context-docs-f615`). This file freezes the schema, status strings, event log, payloads, and autonomy. If those docs and this file disagree, **this file wins**.

The local prototype used a shorter patient status set (`waiting` / `triaged` / `roomed` / `in_visit` / `completed`, and staff could set `left`). Do not port `triaged`, `roomed`, or `in_visit`. The strings below are the written plan, and they are the ones to implement.

All examples are fictional. Use synthetic patients, providers, and clinics only. Never commit real patient data, webhook URLs, or tokens.

## Stack (do not reinvent)

One Next.js app (TypeScript, Tailwind, App Router): patient routes and a `/staff` route group. Prisma against **SQLite locally** and **Postgres (Neon) in production**. Same schema in both places. Prisma `enum`s are stored as strings on SQLite and as enums on Postgres. `Json` columns are JSON text on SQLite and `jsonb` on Postgres; application code treats both as JSON.

Secrets live in env vars, never in the repo: `DATABASE_URL`, `GROKBOT_TRIAGE_WEBHOOK_URL`, `GROKBOT_DISCHARGE_WEBHOOK_URL`, `GROKBOT_API_TOKEN`, `STAFF_PASSWORD`. If `GROKBOT_DISCHARGE_WEBHOOK_URL` is unset and `GROKBOT_SCHEDULE_WEBHOOK_URL` is set, use the schedule URL. That name is the idea brief's label for this same Bot B routine.

- **Bot A** (`grok_bot_a`) owns workflow 1, check-in / triage, and only `GROKBOT_TRIAGE_WEBHOOK_URL`.
- **Bot B** (`grok_bot_b`) owns workflow 2, discharge / close, call-next, and the scenario events, and only the discharge URL above.

One webhook is never handled by both bots. If a webhook URL is unset, the app runs local fallback logic and still uses this status machine. Callbacks are idempotent on `idempotency_key`, and a retry with the same patient id and target status must not double-assign a room, a provider, or a queue slot.

Bot callbacks send both of these headers when `GROKBOT_API_TOKEN` is set:

```http
Authorization: Bearer <GROKBOT_API_TOKEN>
x-grokbot: triage
```

`x-grokbot` is `triage` for Bot A and `discharge` for Bot B. A missing or wrong token returns `401`. When the token env is unset, the app does not accept remote callbacks; the demo uses local fallback only.

Every patient-facing string repeats the disclaimer: "This is not a diagnosis. If this is an emergency call 911." `is_diagnosis` is always `false`. The API rejects `true` with `400`.

## 1. Data model

Prisma field names are camelCase. JSON on the wire is snake_case. One row per check-in (not a long-lived chart). **Patient status lives only on `Patient`.** `Visit` is 1:1 and holds the after-visit summary and follow-up. Create the `Visit` row in the same transaction as the `Patient`.

```prisma
model Patient {
  id                      String        @id @default(cuid())
  name                    String
  age                     Int?
  symptoms                String
  bodyArea                String?
  bodyView                String?
  checkInCode             String        @unique
  status                  PatientStatus @default(checked_in)
  esiLevel                Int?
  esiLevelOriginal        Int?
  esiSource               EsiSource?
  esiLabel                String?
  isDiagnosis             Boolean       @default(false)
  redFlags                Json
  escalate                Boolean       @default(false)
  escalateAcknowledgedAt  DateTime?
  triageReason            String?
  recommendedRole         String?
  waitEstimateMin         Int?
  statusPageText          String?
  queuePosition           Int?
  leftReason              LeftReason?
  roomId                  String?
  providerId              String?
  arrivedAt               DateTime      @default(now())
  createdAt               DateTime      @default(now())
  updatedAt               DateTime      @updatedAt
  room                    Room?         @relation(fields: [roomId], references: [id])
  provider                Provider?     @relation(fields: [providerId], references: [id])
  visit                   Visit?
  tasks                   Task[]
  events                  Event[]
  messages                Message[]
}

model Room {
  id          String     @id @default(cuid())
  name        String     @unique
  status      RoomStatus @default(open)
  downReason  String?
  patients    Patient[]
  updatedAt   DateTime   @updatedAt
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
  id                 String     @id @default(cuid())
  type               TaskType
  status             TaskStatus @default(pending)
  requiresApproval   Boolean    @default(true)
  title              String
  rationale          String
  recommendedAction  String
  expectedBenefit    String
  payload            Json
  patientId          String?
  patient            Patient?   @relation(fields: [patientId], references: [id])
  createdBy          Actor
  decidedBy          String?
  decisionNote       String?
  decidedAt          DateTime?
  createdAt          DateTime   @default(now())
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

`bodyArea` uses `react-body-highlighter` slugs (`chest`, `abs`, `knees`, `head`, `neck`, `lower-back`, and the library's other region names). `bodyView` is `front` or `back`. `redFlags` is a JSON array of strings. `esiLevel` is an integer 1–5 or null before triage. `recommendedRole` is `physician` or `app`. Staff-only fields that the prototype kept in a sidecar (`escalateAcknowledgedAt`, `esiLevelOriginal`, `Event`, `Provider`) live in these tables.

`events` are append-only. Do not update or delete them.

## 2. Status strings

### Patients

Exact `PatientStatus` values:

`checked_in` → `triaging` → `waiting` → `called` → `in_progress` → `completed`

Plus `escalated` and `left`.

No other patient status exists. Do not emit `triaged`, `roomed`, `with_provider`, `discharged`, `left_without_being_seen`, `no_show`, or `cancelled` as a patient status. A no-show or a cancellation is `left` with `leftReason`.

| From | To | Who |
| --- | --- | --- |
| `checked_in` | `triaging` | App, in the same request as submit, before the triage webhook |
| `triaging` | `waiting` | Bot A or local fallback, when `escalate` is false |
| `triaging` | `escalated` | Bot A or local fallback, when a red flag is present |
| `waiting` | `called` | Bot B call-next, or staff |
| `escalated` | `called` | Bot B call-next, or staff. Red-flag rows stay pinned until `escalateAcknowledgedAt` is set; pinning does not block the call |
| `called` | `in_progress` | Staff, Start |
| `in_progress` | `completed` | Staff, Complete. This is the discharge trigger |
| `checked_in`, `triaging`, `waiting`, `called`, `escalated`, `in_progress` | `left` | Staff "Mark left", or the no-show scenario |

`completed` and `left` are terminal. Any other transition returns `409` and writes no row and no event. A callback that repeats the current status returns `200` with `replayed: true`.

`leftReason`: `walked_out`, `no_show`, `cancelled`, `other`.

Board sort: unacknowledged red flags (`escalate` true and `escalateAcknowledgedAt` null) pinned first, then `esiLevel` ascending (1 is most urgent), then `arrivedAt` ascending.

Patient-facing ESI copy (`esiLabel`):

| `esiLevel` | `esiLabel` |
| --- | --- |
| 1 | Immediate — you'll be seen right away |
| 2 | Very soon |
| 3 | Soon |
| 4 | Please have a seat |
| 5 | Standard visit |

When status is `called` or `in_progress`, patient payloads include `room_name` (for example "Room 2"). The page tells them where to go. It does not state a diagnosis.

### Rooms

`open`, `occupied`, `cleaning`, `down`.

`open` is the free state from the clinic brief. Do not use `available` as a room status. A room in `cleaning` that staff sets back to `open` may start call-next. Call-next with no `open` room returns `409`.

### Providers

`available`, `with_patient`, `late`, `off`.

`late` keeps `lateMinutes` and `expectedBackAt`. The provider is still the assigned clinician until a reassignment task is approved.

### Tasks

`TaskStatus`: `pending`, `approved`, `rejected`, `cancelled`.

`TaskType`: `publish_avs`, `book_followup`, `reassign_provider`, `cancel_visit`, `reschedule_followup`, `escalate_beyond_notify`, `send_care_message`.

`Actor`: `patient`, `staff`, `grok_bot_a`, `grok_bot_b`, `system`.

`MessageStatus`: `draft`, `pending_approval`, `sent`, `failed`.

`EsiSource`: `bot`, `staff`, `fallback`.

## 3. Event log

Every state change appends one `Event`. `type` is a dotted string. `idempotencyKey` is unique. `payload` is a JSON object whose required keys are listed below. Other keys are allowed; missing required keys are `400`.

Envelope:

```json
{
  "id": "evt_syn_1001",
  "type": "patient.checked_in",
  "occurred_at": "2026-12-02T14:05:00-05:00",
  "actor": "patient",
  "patient_id": "pat_syn_alex",
  "room_id": null,
  "provider_id": null,
  "task_id": null,
  "idempotency_key": "patient.checked_in:pat_syn_alex",
  "payload": {}
}
```

| `type` | Required `payload` | When |
| --- | --- | --- |
| `patient.checked_in` | `check_in_code`, `body_area`, `symptoms` | Submit. Plan alias `visit.created` must not be emitted |
| `patient.triaged` | `esi_level`, `esi_label`, `is_diagnosis`, `red_flags`, `escalate`, `from_status`, `to_status` | Bot A sets `waiting` or `escalated`. Staff override includes `esi_level_original` and `overridden: true` |
| `patient.queue_reordered` | `ordered_patient_ids` | Bot reorders the waiting queue without changing ESI |
| `clinic.call_next` | `open_room_ids`, `provider_ids` | Room returned to `open` or a provider became `available`. Bot B answers with an assignment |
| `patient.called` | `room_id`, `room_name`, `provider_id` | Status becomes `called`. Do not emit `patient.roomed` |
| `patient.started` | `room_name` | Staff starts the visit |
| `patient.completed` | `room_id` | Staff completes the visit. Do not emit `patient.discharged` |
| `patient.left` | `left_reason` | Status becomes `left` |
| `patient.no_show` | `left_reason` (`no_show`), `patient_id`, `issue`, `why_it_matters`, `recommended_action`, `expected_benefit` | Scenario button. Status is `left`, not a separate status |
| `patient.escalated` | `red_flags`, `esi_level` | Same transition as a red-flag `patient.triaged`; write both |
| `patient.status_page_updated` | `status_page_text` | Bot rewrites the patient status line |
| `provider.late` | `late_minutes`, `expected_back_at`, `issue`, `why_it_matters`, `recommended_action`, `expected_benefit` | Scenario or staff |
| `provider.available` | `from_status` | Provider is free again |
| `room.down` | `reason`, `issue`, `why_it_matters`, `recommended_action`, `expected_benefit` | Scenario or staff |
| `room.open` | `from_status` | Room is free. Do not emit `room.available` |
| `room.occupied` | `patient_id` | Patient placed in the room |
| `room.cleaning` | `patient_id` | Discharge turnover |
| `followup.suggested` | `suggested_at` | Bot drafts a slot. Does not book it |
| `followup.sent` | `message_id`, `changes_care` | A non-care-changing check-in was sent |
| `followup.reply` | `getting_worse`, `body` | Patient reply |
| `task.created` | `task_type`, `requires_approval` | Approval task inserted |
| `task.approved` | `task_type` | Staff approve |
| `task.rejected` | `task_type` | Staff reject |

Example, red-flag triage (synthetic):

```json
{
  "type": "patient.triaged",
  "actor": "grok_bot_a",
  "patient_id": "pat_syn_alex",
  "idempotency_key": "patient.triaged:pat_syn_alex:escalated",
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

## 4. Webhooks and callbacks

The app POSTs JSON to the bot. The bot calls back with PATCH or POST. Dates are ISO 8601 with offset.

### Workflow 1 — check-in / triage (Bot A)

On submit the app stores the patient at `checked_in`, appends `patient.checked_in`, sets `triaging`, then POSTs `GROKBOT_TRIAGE_WEBHOOK_URL`.

```json
{
  "event": "patient.checked_in",
  "idempotency_key": "patient.checked_in:pat_syn_alex",
  "occurred_at": "2026-12-02T14:05:00-05:00",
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

Callback: `PATCH /api/patients/:id`

No red flag, queue as ESI 3:

```json
{
  "idempotency_key": "patient.triaged:pat_syn_alex:waiting",
  "status": "waiting",
  "esi_level": 3,
  "esi_source": "bot",
  "esi_label": "Soon",
  "is_diagnosis": false,
  "red_flags": [],
  "escalate": false,
  "triage_reason": "Chest tightness on stairs, no trouble breathing described. Queue as ESI 3. This is not a diagnosis.",
  "recommended_role": "physician",
  "wait_estimate_min": 25,
  "status_page_text": "Soon. Estimated wait about 25 minutes. This is not a diagnosis. If this is an emergency call 911."
}
```

Red flag, from the idea brief's callback shape. `esi_label` is the plain-language string, not a clinical term:

```json
{
  "idempotency_key": "patient.triaged:pat_syn_alex:escalated",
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

`200` response:

```json
{
  "patient_id": "pat_syn_alex",
  "status": "escalated",
  "applied": true,
  "replayed": false
}
```

Local keyword fallback that sets ESI uses the same PATCH shape with `esi_source: "fallback"`. Red-flag phrases: exertional chest pain, trouble breathing, sudden face or arm weakness, severe bleeding, fainting, and suicidal language. The bot does not tell the patient to go home.

### Workflow 2 — discharge / close (Bot B)

Staff Complete sets `completed`, sets the room to `cleaning`, appends `patient.completed` and `room.cleaning`, then POSTs `GROKBOT_DISCHARGE_WEBHOOK_URL`.

```json
{
  "event": "patient.completed",
  "idempotency_key": "patient.completed:pat_syn_alex",
  "occurred_at": "2026-12-02T15:10:00-05:00",
  "patient": {
    "id": "pat_syn_alex",
    "name": "Alex Rivera (synthetic)",
    "age": 34,
    "status": "completed",
    "esi_level": 2,
    "symptoms": "Chest tightness walking up stairs since this morning",
    "body_area": "chest",
    "triage_reason": "Exertional chest pain should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.",
    "room": { "id": "room_syn_2", "name": "Room 2", "status": "cleaning" },
    "provider": { "id": "prov_syn_lee", "name": "Dr. Lee (synthetic)", "status": "available" }
  }
}
```

Callback: `PATCH /api/patients/:id/discharge`

The draft is stored on `Visit` and is **not** copied to `avsFinal` and **not** shown on the patient page. Booking the follow-up slot is a `book_followup` task. Room turnover to `cleaning` is already done; the bot does not need to repeat it.

```json
{
  "idempotency_key": "discharge:pat_syn_alex",
  "avs_draft": "You were seen for chest tightness that started on the stairs. Rest today. Come back or call 911 if breathing becomes hard or the pain gets worse. This is not a diagnosis.",
  "discharge_instructions": "Rest today. Return if symptoms worsen.",
  "status_page_text": "Your visit is finished. A summary will appear here after the clinic reviews it.",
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
      "rationale": "A slot was suggested. Booking changes the care plan.",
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

`200` response:

```json
{
  "patient_id": "pat_syn_alex",
  "status": "completed",
  "avs_draft_saved": true,
  "avs_visible_to_patient": false,
  "task_ids": ["task_syn_avs", "task_syn_followup"],
  "replayed": false
}
```

Call-next uses the same Bot B URL when a room returns to `open` or a provider becomes `available`. Event name: `clinic.call_next`. The app sends the `open` rooms, `available` providers, and the waiting or escalated queue. Callback is `POST /api/clinic/call-next` (Bot B) or staff `POST /api/rooms/call-next`. Body:

```json
{
  "idempotency_key": "patient.called:pat_syn_alex",
  "patient_id": "pat_syn_alex",
  "room_id": "room_syn_2",
  "provider_id": "prov_syn_lee",
  "status": "called",
  "status_page_text": "Go to Room 2. This is not a diagnosis. If this is an emergency call 911."
}
```

`200` includes `room_name`. `409` when the room is not `open` or the provider is not `available` and not `late`. Initial assignment is autonomous. Changing a provider who is already assigned is not; that is a `reassign_provider` task.

### Scenario events (Bot B)

These three staff buttons POST to the same discharge URL. Each callback may update autonomous fields and may insert tasks. Applying an approval-required change directly returns `202` with a task and does not change care.

`provider.late` — button "Dr. Lee 30 min late":

```json
{
  "event": "provider.late",
  "idempotency_key": "provider.late:prov_syn_lee:30",
  "occurred_at": "2026-12-02T14:40:00-05:00",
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

`room.down` — button "Room 3 down":

```json
{
  "event": "room.down",
  "idempotency_key": "room.down:room_syn_3",
  "occurred_at": "2026-12-02T14:41:00-05:00",
  "issue": "Room 3 is down",
  "why_it_matters": "That room cannot take the next patient until it is open again.",
  "recommended_action": "Call the next patient into another open room with the same provider.",
  "expected_benefit": "The queue keeps moving while Room 3 is out.",
  "room": {
    "id": "room_syn_3",
    "name": "Room 3",
    "status": "down",
    "reason": "Exam light failed (synthetic demo)"
  },
  "occupant_patient_id": null
}
```

`patient.no_show` — button "Patient no-show". The named patient is whoever the button targets; the demo target is the synthetic patient currently `called`.

```json
{
  "event": "patient.no_show",
  "idempotency_key": "patient.no_show:pat_syn_alex",
  "occurred_at": "2026-12-02T14:50:00-05:00",
  "issue": "Alex Rivera (synthetic) did not arrive when called",
  "why_it_matters": "Room 2 is held and the next patient is still waiting.",
  "recommended_action": "Mark the patient left and turn the room over for the next call.",
  "expected_benefit": "The room is free for the next patient.",
  "patient": {
    "id": "pat_syn_alex",
    "name": "Alex Rivera (synthetic)",
    "status": "called",
    "room_id": "room_syn_2"
  }
}
```

Scenario callback: `POST /api/clinic/scenario-result`

```json
{
  "idempotency_key": "scenario-result:provider.late:prov_syn_lee:30",
  "source_event": "provider.late",
  "autonomous": {
    "provider_id": "prov_syn_lee",
    "provider_status": "late",
    "ordered_patient_ids": ["pat_syn_jordan", "pat_syn_alex"],
    "status_page_text_by_patient": {
      "pat_syn_alex": "Dr. Lee is running about 30 minutes late. You are still on the list. This is not a diagnosis. If this is an emergency call 911."
    }
  },
  "tasks": [
    {
      "type": "reassign_provider",
      "requires_approval": true,
      "title": "Reassign Dr. Lee's waiting patients",
      "rationale": "Dr. Lee (synthetic) is 30 minutes late. Moving a patient to another provider changes who sees them.",
      "recommended_action": "Move Alex Rivera (synthetic) to Dr. Patel (synthetic), or keep Dr. Lee.",
      "expected_benefit": "About 30 minutes less wait if Patel is available.",
      "payload": {
        "patient_id": "pat_syn_alex",
        "from_provider_id": "prov_syn_lee",
        "to_provider_id": "prov_syn_patel"
      }
    }
  ]
}
```

`200` when only autonomous fields applied. `202` when a task was created instead of a care change:

```json
{
  "applied": ["provider_status", "queue_order", "status_page_text"],
  "task_ids": ["task_syn_reassign"],
  "replayed": false
}
```

### Approval endpoints

Staff only (shared staff password once login exists; no bot token).

`POST /api/tasks/:id/approve`

```json
{ "note": "Approved by front desk (synthetic)." }
```

```json
{
  "task_id": "task_syn_avs",
  "status": "approved",
  "applied": "avs_final_published"
}
```

`POST /api/tasks/:id/reject`

```json
{ "note": "Rewrite the second sentence." }
```

```json
{
  "task_id": "task_syn_avs",
  "status": "rejected",
  "applied": null
}
```

Approve on `publish_avs` copies `avsDraft` to `avsFinal`, sets `avsApprovedAt`, and reveals it on the patient page. Approve on `book_followup` sets `followUpBookedAt`. Approve on `reassign_provider` changes `providerId`. Reject changes nothing else. A second approve returns `200` with `replayed: true`.

## 5. Autonomy

Grok may do the left column without a task. The right column always inserts a `Task` with `requiresApproval: true` and `status: pending`, and waits for approve or reject.

| Grok may do on its own | Staff must approve |
| --- | --- |
| Set ESI level, label, rationale, wait estimate, and `esiSource` (`bot` or `fallback`). Keep `is_diagnosis` false. Staff override preserves `esiLevelOriginal` in the event log | — |
| Set status to `waiting` or `escalated`, and pin a red flag on the board | Escalate a red-flag patient beyond notifying (tell them to leave, contact emergency services for them, or otherwise change care). Task type `escalate_beyond_notify` |
| Rewrite `statusPageText` | A patient message with `changesCare: true`. Task type `send_care_message` |
| Reorder patients who are `waiting` or `escalated`, without changing ESI | — |
| Initial call-next: assign an `open` room and an `available` or `late` provider, set `called`, include `room_name` | Reassign a provider who is already on the patient. Task type `reassign_provider` |
| On discharge, save `avsDraft` and `dischargeInstructions`, and set the room to `cleaning` | Publish the after-visit summary to the patient. Task type `publish_avs` |
| Suggest a follow-up slot (`followup.suggested`) and send a later check-in that only asks how they are (`followup.sent`, `changesCare: false`) | Book, cancel, or reschedule that slot. Task types `book_followup`, `cancel_visit`, `reschedule_followup` |
| On `followup.reply` with `getting_worse: true`, set `Visit.gettingWorse` and open an `escalate_beyond_notify` task if the next step would change care | Any further outreach that changes care |
| Mark a provider `late` or a room `down` when a scenario button fires, and move a patient to another `open` room **with the same provider** | Any scenario recommendation that changes provider, cancels the visit, or sends care-changing copy |

Bots do not call the approve or reject endpoints.

## 6. Scenario panel and Clinic Pulse

The staff scenario panel has three buttons. Each one writes the entity state, appends the event, and POSTs the matching webhook in section 4. If the webhook is unset, local fallback fills the same fields.

| Button | State it writes |
| --- | --- |
| Dr. Lee 30 min late | `Provider` `prov_syn_lee`: `status` `late`, `lateMinutes` 30, `expectedBackAt` now + 30 minutes. Event `provider.late` |
| Room 3 down | `Room` `room_syn_3`: `status` `down`, `downReason` set. Event `room.down`. Occupant, if any, stays assigned until call-next moves them |
| Patient no-show | Target patient: `status` `left`, `leftReason` `no_show`. Their room, if `occupied`, becomes `cleaning`. Events `patient.no_show` and `patient.left` |

Clinic Pulse is a read model, not a table. It shows the newest scenario event that is still relevant (`provider.late` while that provider is `late`, `room.down` while that room is `down`, `patient.no_show` for that `left` patient) and the pending `Task` linked from the event.

| Pulse field | Read from |
| --- | --- |
| Issue | `Event.payload.issue`, else `Task.title` |
| Why it matters | `Event.payload.why_it_matters`, else `Task.rationale` |
| Recommended action | `Task.recommendedAction`, else `Event.payload.recommended_action` |
| Approval needed | `Task.requiresApproval`. False when there is no task |
| Expected benefit | `Task.expectedBenefit`, else `Event.payload.expected_benefit` |

The pulse also reads the underlying rows so the board and the pulse cannot disagree: `Provider.status` and `lateMinutes`, `Room.status`, `Patient.status` and `leftReason`, and `Task.status`. A `rejected` or `approved` task drops off the pulse. The entity status stays until a later event changes it (a provider does not become `available` just because staff rejected a reassignment).

Synthetic pulse after "Dr. Lee 30 min late":

| Field | Value |
| --- | --- |
| Issue | Dr. Lee (synthetic) is 30 minutes late |
| Why it matters | Alex Rivera (synthetic) is waiting on that provider |
| Recommended action | Move Alex Rivera (synthetic) to Dr. Patel (synthetic), or keep Dr. Lee |
| Approval needed | true |
| Expected benefit | About 30 minutes less wait if Patel is available |

## Local fallback

When the triage URL is unset, check-in still ends in `waiting` or `escalated` using the red-flag list and `bodyArea`. When the discharge URL is unset, Complete still saves a plain-language `avsDraft` marked as a template and still creates the `publish_avs` task. Scenario buttons still write status and events, and Clinic Pulse still renders from those rows. Fallback and bots share this contract.
