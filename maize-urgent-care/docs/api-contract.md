# API contract

This file freezes webhook and callback JSON for Maize Urgent Care. The status machine and autonomy table stay in [SPEC.md](../SPEC.md) at commit `19f9980` (spec blob `83d8a096`). This file does not replace SPEC. It closes the fields SPEC left open for Workflow 2.

JSON on the wire is snake_case. `GET /api/patients/:id` stays camelCase.

| Workflow | Env var | Callback |
| --- | --- | --- |
| 1. Check-in / triage | `GROKBOT_TRIAGE_WEBHOOK_URL` | `PATCH /api/patients/:id` |
| 2. Discharge and close | `GROKBOT_DISCHARGE_WEBHOOK_URL` | `PATCH /api/patients/:id/discharge` |
| Scenario / Clinic Pulse | `GROKBOT_SCENARIO_WEBHOOK_URL` | `POST /api/clinic/scenario-result` |

Workflow 2 is only `visit.completed` and `followup.reply`. It does not handle check-in or scenario events. One webhook is never handled by both bots.

Outbound posts send `Idempotency-Key` and do not send the bearer token. When a signing secret is set, the app also sends `x-grokbot-signature` (`t=<unix>,v1=<hex HMAC-SHA256 of "${t}.${rawBody}">`). The per-workflow secret (`GROKBOT_TRIAGE_WEBHOOK_SECRET`, `GROKBOT_DISCHARGE_WEBHOOK_SECRET`, or `GROKBOT_SCENARIO_WEBHOOK_SECRET`) wins over `GROKBOT_WEBHOOK_SIGNING_SECRET` both when signing and when verifying. Callbacks into the app send `Authorization: Bearer $GROKBOT_API_TOKEN` and `x-grokbot` set to the workflow. A missing or wrong token is 401. When the token is unset, remote callbacks are rejected and the matching `lib/` fallback runs. If the callback includes `x-grokbot-signature`, the app verifies it with that same secret. `t` must be within 5 minutes of the server clock; a stale, future, malformed, or mismatched signature is 401. A callback with no signature header is still accepted when the bearer token is valid. A body `idempotency_key` that disagrees with the header is 400. A stored key returns the stored body with `replayed: true` and writes nothing.

Every patient-facing string must include the full sentence: "This is not a diagnosis. If this is an emergency call 911." The discharge handler accepts that sentence in `discharge_instructions` and `status_page_text`. It does not strip it and it does not return 400 for including it. If the sentence is missing, the app appends it before saving.

## Who sends the follow-up check-in

The **app** sends it. The bot does not. There is no `messages` array on the discharge callback. After a successful `visit.completed` apply (bot callback or fallback), the app inserts one `Message`:

- `direction`: `outbound`
- `channel`: `in_app`
- `changesCare`: false
- `status`: `sent`
- `body`: `Hi {Patient.name}, how are you feeling after your visit? You can reply that you feel about the same, or that you feel worse. This is not a diagnosis. If this is an emergency call 911.`

It writes `followup.sent` with `message_id` and `changes_care: false`. This does not run on `followup.reply`.

## `visit.completed` inbound

`POST $GROKBOT_DISCHARGE_WEBHOOK_URL`  
`Idempotency-Key: visit.completed:{patient_id}`

`occurred_at` is required. Staff Complete has already set `completed`, `completedAt`, and `visit.completed`. The room is still `occupied`. The provider has already been set `available` when they were `with_patient`, unless they are `late` or `off`.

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

`room` and `provider` are null when the visit has none. Do not invent a free room or provider in `call_next_recommendation.reason` unless this payload shows that status.

## `PATCH /api/patients/:id/discharge` for `visit.completed`

Headers: `Idempotency-Key: discharge:{patient_id}`, `Authorization: Bearer <GROKBOT_API_TOKEN>`, `x-grokbot: discharge`.

The handler **applies these fields**. It does not replace them with its own draft. Omit `event`, or set it to `visit.completed`.

```json
{
  "idempotency_key": "discharge:pat_syn_alex",
  "avs_draft": "You were seen for chest tightness that started on the stairs. Rest today. Come back or call 911 if breathing becomes hard or the pain gets worse. This is not a diagnosis. If this is an emergency call 911.",
  "discharge_instructions": "Rest today. Return if symptoms worsen. This is not a diagnosis. If this is an emergency call 911.",
  "status_page_text": "Your visit is finished. A summary will appear here after the clinic reviews it. This is not a diagnosis. If this is an emergency call 911.",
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

Apply order:

1. Save `avs_draft` onto `Visit.avsDraft` and `discharge_instructions` onto `Visit.dischargeInstructions`. Do not set `avsFinal`. Write `avs.drafted` with payload `avs_draft` and `call_next_reason` (the recommendation reason). Write `followup.suggested` with `suggested_at` from `follow_up_suggestion.suggested_at`, and set `Visit.followUpSuggestedAt`. Write `patient.status_page_updated` and set `Patient.statusPageText` from `status_page_text` after the disclaimer rule above.
2. If `room_id` is null, skip room turnover. Otherwise set that room `cleaning`, write `room.cleaning` (`patient_id`), then set it `available`, write `room.available` (`from_status: "cleaning"`), and clear `Patient.roomId`. `room_status_after` must be `available`. The handler does not honor any other final status.
3. Insert each task with `requiresApproval: true`. Do not book the follow-up. Write `task.created` per task.
4. Ignore `call_next_recommendation.apply` even if it is true. Do not set any patient to `called`.

`call_next_recommendation.reason` is stored on the `avs.drafted` event as `call_next_reason`. `GET /api/staff/pulse` reads the newest such event and returns it as `call_next_recommendation`. That is the only Pulse field this workflow writes. Rejecting or approving a task does not delete the reason.

Then the app sends the follow-up check-in message described above.

`200`:

```json
{
  "patient_id": "pat_syn_alex",
  "status": "completed",
  "room_status": "available",
  "avs_draft_saved": true,
  "avs_visible_to_patient": false,
  "task_ids": ["task_id_avs", "task_id_followup"],
  "replayed": false
}
```

`room_status` is null when `room_id` was null. A second request with the same `Idempotency-Key` returns that body and does not turn the room over again. The fallback builds this same JSON and runs this same applier.

## `followup.reply` inbound

`POST /api/patients/:id/follow-up-reply` stores the inbound `Message` first, then POSTs `GROKBOT_DISCHARGE_WEBHOOK_URL`.

`occurred_at` is **not required**. SPEC's example omits it. If the app includes it, it is ISO-8601 and the bot may ignore it. The app uses the request time when it is absent.

Idempotency key, inbound and in the body:

`followup.reply:{patient_id}:worse` or `followup.reply:{patient_id}:same`

SPEC's example `followup.reply:pat_syn_alex` is the worse reply without the suffix. The implemented key always has `:worse` or `:same`, so the two replies do not collide and a retry of the same reply replays.

```json
{
  "event": "followup.reply",
  "idempotency_key": "followup.reply:pat_syn_alex:worse",
  "callback_url": "https://maize-urgent-care.example/api/patients/pat_syn_alex/discharge",
  "patient_id": "pat_syn_alex",
  "message_id": "msg_syn_reply",
  "getting_worse": true,
  "body": "The tightness is worse when I climb stairs tonight. (synthetic)"
}
```

`getting_worse: false` uses the key suffix `:same` and a body such as `I feel about the same. (synthetic)`.

## `PATCH /api/patients/:id/discharge` for `followup.reply`

This is the same route and a **different** idempotency key from the inbound post and from `discharge:{patient_id}`. The handler must not turn a room over, must not clear `roomId`, and must not write a new AVS draft.

Headers: `Idempotency-Key: followup.effect:{patient_id}:worse` or `:same`, bearer token, `x-grokbot: discharge`.

`event` is required and must be `followup.reply`. Without that value, the route treats the body as `visit.completed`.

Worse:

```json
{
  "idempotency_key": "followup.effect:pat_syn_alex:worse",
  "event": "followup.reply",
  "getting_worse": true,
  "reply_body": "The tightness is worse when I climb stairs tonight. (synthetic)",
  "status_page_text": "We logged your reply. A staff member will review it. This is not a diagnosis. If this is an emergency call 911.",
  "tasks": [
    {
      "type": "escalate_beyond_notify",
      "requires_approval": true,
      "title": "Alex Rivera (synthetic) says they feel worse",
      "rationale": "The reply says symptoms feel worse. The next step must not change care unless staff approve it.",
      "recommended_action": "Review the reply. Reject it to leave care unchanged.",
      "expected_benefit": "Staff see the reply. No care-changing message is sent.",
      "payload": {
        "patient_id": "pat_syn_alex",
        "message_id": "msg_syn_reply",
        "getting_worse": true,
        "reply_body": "The tightness is worse when I climb stairs tonight. (synthetic)"
      }
    }
  ]
}
```

About the same: `getting_worse` false, no `tasks` array (or an empty one). `status_page_text` may say the reply was logged. The handler writes `followup.reply` and updates `statusPageText` only. It does not set `Visit.gettingWorse` (a previous true value stays), and it does not insert `escalate_beyond_notify`.

Effects when `getting_worse` is true:

- Set `Visit.gettingWorse` to true.
- Write `followup.reply` with `getting_worse: true` and `body` equal to `reply_body`.
- Insert one `escalate_beyond_notify` task. Do not send a care-changing message. Do not tell the patient to leave and do not contact emergency services.

### `escalate_beyond_notify` payload

Frozen shape. All four keys are required when the task is created from this callback. `message_id` is the inbound `Message` id from the webhook.

```json
{
  "patient_id": "pat_syn_alex",
  "message_id": "msg_syn_reply",
  "getting_worse": true,
  "reply_body": "The tightness is worse when I climb stairs tonight. (synthetic)"
}
```

Approving the task records `task.approved` and does nothing else: no message is sent, status does not change, and emergency services are not contacted. Rejecting writes `task.rejected` and changes nothing else.

`200` for a reply callback:

```json
{
  "patient_id": "pat_syn_alex",
  "event": "followup.reply",
  "getting_worse": true,
  "task_ids": ["task_id_escalate"],
  "replayed": false
}
```

`task_ids` is empty when `getting_worse` is false.

When `GROKBOT_DISCHARGE_WEBHOOK_URL` is unset, or the POST is not a 2xx, the app calls the same two appliers. The follow-up effect is not limited to the fallback path. A delivered webhook waits for this callback before the effect is written. The inbound message is already stored either way.
