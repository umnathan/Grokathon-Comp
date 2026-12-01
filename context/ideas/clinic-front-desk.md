# Idea: AI front desk (Maize Urgent Care)

A patient at an urgent care or outpatient clinic checks in on a phone, describes symptoms in plain English, and taps where it hurts on a body silhouette. The front desk bot proposes an ESI-style queue priority, surfaces red flags to staff, posts an estimated wait, and puts the patient on a live board. When a room turns over, a second workflow calls the next patient and assigns a provider and room. When the visit ends, it drafts an after-visit summary for staff to approve and can offer a follow-up slot.

The product is an AI front desk that runs intake, the waiting room, and close-out — not a chatbot and not a diagnosis engine. Urgency is a **queueing aid** for clinic staff, who see every bot result and can override it. Red-flag cases escalate immediately and cannot be buried in the queue. The demo uses synthetic patients only. Injury-photo upload is a stretch goal.

**Current lean:** a close second to the print shop when regulatory concerns are ignored, because this is a theoretical / demo product and the clinic has a wide surface of automatable workflows. It has not been chosen as the final entry.

## The two workflows

### Workflow 1 — Triage and queue

Triggered when the patient submits check-in.

1. The app creates the patient / visit in a triaging state and POSTs `{ event: "patient.checked_in" }` (plan name: `visit.created`) to the triage webhook, or runs a local keyword + `body_area` fallback.
2. The triage bot proposes an ESI-style level (1 immediate through 5 non-urgent), a short rationale, optional red flags, a recommended role, and a wait estimate. This is a queue recommendation, not a diagnosis.
3. The patient status page shows plain-language priority and a wait estimate. The staff board gets a new row, with red flags pinned at the top until acknowledged.
4. Staff can override the ESI level. The original bot value should stay in an event log.

Red-flag examples used in the local fallback: exertional chest pain, trouble breathing, sudden face or arm weakness, severe bleeding, fainting, and suicidal language. Patient copy may say to call 911 if they think this is an emergency; the bot does not tell them to go home.

### Workflow 2 — Call next and close

Triggered when staff marks a room ready (or a provider available), and again when a visit is completed.

1. The scheduling bot (or local fallback) picks the waiting or acknowledged escalated patient with the highest urgency, then earliest arrival, assigns an open room and an available provider, and sets status to called / roomed.
2. The patient page should read a room name (for example, "go to Room 2"), not a diagnosis. This room-name display is still a known gap in the prototype's patient API.
3. Staff start and complete the visit.
4. On complete, the bot drafts an after-visit summary. It is not shown to the patient until staff approve or edit it. The same step can suggest a follow-up slot for staff to book.

## Screens

### Patient

| Screen | Actions | Notes |
| --- | --- | --- |
| Check-in | Show back, Show front, Submit check-in | Display name, symptoms, `react-body-highlighter` body picker, hidden `body_area`. Disclaimer visible before submit. Age is collected in the prototype. |
| My visits | View visit, New check-in | Looked up by check-in code in the written plan; the prototype uses the patient id in the URL. |
| Wait status | Refresh / poll | Queue priority in plain words, wait estimate, and (intended) room when called. |
| After visit | Confirm follow-up | Only after staff approve the summary. |

Every patient-facing screen should repeat a short disclaimer: this is not a medical diagnosis, and if they think it is an emergency they should call 911.

Queue levels in patient copy used by the prototype:

| Level | Plain words |
| --- | --- |
| 1 | Immediate — you'll be seen right away |
| 2 | Very soon |
| 3 | Soon |
| 4 | Please have a seat |
| 5 | Standard visit |

### Staff

| Screen | Actions | Notes |
| --- | --- | --- |
| Login | Sign in | Shared staff password is listed as a future env, but the prototype has no login yet so the demo stays clickable. |
| Live board | Open visit, Acknowledge red flag, Override urgency, Start, Complete, Mark left | Polls on an interval. Sorted by ESI then arrival. Red flags stay pinned until acknowledged. |
| Visit detail | Override ESI, assign, start or complete, approve or edit after-visit summary, book follow-up, event log | |
| Rooms and providers | Mark room open / occupied / cleaning, call next | Setting a cleaning room back to open can call the next patient. Call-next should fail clearly when no room is free. |

## Data model

Written plan status machine: `checked_in` → `triaging` → `waiting` → `called` → `in_progress` → `completed`, plus `escalated`, and `left` or `cancelled` before in progress.

The **local prototype** is slightly simpler:

- **Patient** — intake plus triage fields. Status: `waiting` / `triaged` / `roomed` / `in_visit` / `completed` (staff can also set `left`). Fields include `name`, `age`, `symptoms`, `body_area`, `esi_level`, `red_flags`, `triage_reason`, `room_id`, `wait_estimate_min`.
- **Room** — `open` / `occupied` / `cleaning`; seed includes several named rooms.
- **Visit** — provider, after-visit draft, approval flag, follow-up, completed time.

Some staff-only state in the prototype (red-flag acknowledgements, original ESI, event log, demo providers) was kept in a gitignored sidecar file because it did not land in the Prisma schema. A production-shaped schema should move that into tables (`escalate_acknowledged_at`, `esi_level_original`, `visit_events`, `providers`).

A fuller planned model used a single `visits` table with check-in code, ESI source, red flags JSON, recommended role, assigned provider and room, AVS draft/final, and `visit_events`.

## API and webhooks

Prototype routes (staff half was added by a second Grok Bot and may differ slightly from the written plan):

| Method | Path | Does |
| --- | --- | --- |
| `POST` | `/api/patients` | Create a check-in, then fire the triage webhook or local fallback |
| `GET` | `/api/patients` | List patients |
| `GET` | `/api/patients/:id` | One patient (confirmation page poll). Currently returns `room_id` but not the room name. |
| `PATCH` | `/api/patients/:id` | Triage fields or status. Bearer token required on bot callbacks when the token env is set and `x-grokbot` is present. The patient allowlist does not accept `left`; the staff route writes that status directly. |
| `GET` / `POST` | `/api/rooms` | List or add rooms |
| `PATCH` | `/api/rooms/:id` | Room status; setting cleaning → open can call the next patient |
| `POST` | `/api/rooms/call-next` | Call next patient; should return a conflict when no room is free |
| `GET` / `POST` | `/api/visits` | Visit records |
| `GET` / `PATCH` | `/api/visits/:id` | Complete, approve, edit summary, book follow-up |
| `GET` | `/api/staff/board` | Live board data |
| `PATCH` | `/api/staff/patients/:id` | Acknowledge, override, assign, start, complete, mark left |

Env names: `GROKBOT_TRIAGE_WEBHOOK_URL`, `GROKBOT_SCHEDULE_WEBHOOK_URL`, optional `GROKBOT_API_TOKEN`.

Example triage callback idea from the plan (queueing aid only, `is_diagnosis` always false):

```json
{
  "status": "escalated",
  "esi_level": 2,
  "esi_label": "emergent",
  "is_diagnosis": false,
  "red_flags": ["exertional chest pain"],
  "escalate": true,
  "rationale": "Exertional chest pain should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.",
  "wait_minutes_estimate": 10,
  "recommended_role": "physician"
}
```

## Unit-economics assumptions (labeled, adjustable)

The clinic pays, not the patient (assumed per-location subscription). Example rates from the plan, all assumptions: 40 visits/day, 26 open days/month, 5 minutes of intake time saved at $22/hour desk wage, 3 minutes of note time saved at $150/hour provider wage, subscription $799/location/month. Those numbers are placeholders for the team to adjust. If after-visit drafting is cut, the value story is intake and queue discipline alone.

## What the prototype already does

A local Next.js prototype named **Maize Urgent Care** was built to test the idea. It is not in this GitHub repository. The patient / check-in half and the staff half were split across two Grok Bots (staff side built by a second bot). All seed data uses clearly labeled synthetic names.

- One Next.js app (TypeScript, Tailwind, App Router) with Prisma and SQLite
- Patient check-in at `/checkin` with **react-body-highlighter** (front/back toggle). A click highlights the region and sets `body_area` (names such as `chest`, `abs`, `knees`, `head`, `neck`, `lower-back`)
- Persistent banner: "This is not a diagnosis. If this is an emergency call 911."
- Local triage fallback in `lib/triage.ts` (keyword + body area) writes ESI 1–5, red flags, rationale, and wait estimate when the webhook is unset
- Confirmation / wait page polls until triage fields are filled. In testing, chest pain on the stairs was flagged "Very soon" with about an 18-minute wait
- Staff live board at `/staff` (polls on an interval, sorted by ESI then arrival, red flags pinned until acknowledged)
- `/staff/rooms` for rooms and providers
- `/staff/patients/[id]` visit detail: override ESI, assign, start or complete, approve or edit the after-visit summary, book follow-up, event log
- After-visit summaries use a deterministic template fallback when no model key is configured
- Local fallback for room turnover / call-next as well

## Gaps

- Extra staff state still lives outside Prisma in a sidecar file; schema should be extended
- Patient status API / wait page does not yet include the room name, so "go to Room 2" is incomplete
- `Mark left` is not in the patient PATCH allowlist
- No staff login
- After-visit drafts are templated, not LLM-written, in the prototype
- Injury-photo upload, email / SMS, insurance, and EHR integrations were left out
- Prototype code is local only, not in this repo

## Expansion ideas

These are product directions, not constraints. Because this is a theoretical / demo business, treat them as workflow surface area the team could automate:

- Insurance checks and billing
- Prescription refills
- Lab result follow-ups
- Staffing forecasts from patient volume
- Telehealth handoffs
- Multi-clinic routing to whichever location has the shortest wait
- Richer AI triage (still as a staff-reviewed queueing aid, with overrides)
