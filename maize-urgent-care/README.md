# Maize Urgent Care

Maize Urgent Care is an AI-run urgent care front desk for the AIET x SpaceXSI Grokathon (theme: Automate a Business). Deadline: Wednesday, December 2, 2026 at midnight ET.

**Doctors treat patients. Grok Bot runs everything else.**

## Contract

Humans and both Grok Bots build against [SPEC.md](SPEC.md). That file is the source of truth for the data model, status strings, events, webhooks, and what Grok may do without staff approval.

## Patient app

Phone check-in with a tap-where-it-hurts body map (`react-body-highlighter`), smart symptom questions, and a live status page (place in line, wait, room ready).

### 3D body map

Step 3 of check-in shows a rotatable WebGL body (three.js) built from the CC0 MakeHuman STLs in `public/models/` (female and male; the patient picks one). Patients tap the spot that hurts to drop a pin. `lib/bodyRegions3d.ts` maps the tapped point to the same `body_area` ids triage and the staff board already use, so the webhook payload is unchanged. A region list and the original SVG map remain as fallbacks when WebGL is unavailable. The exact pin (model, point, and surface normal) is saved on `Patient.bodyPin`, sent as `body_pin` in the `patient.checked_in` event, and shown read-only on the staff visit page under "Where it hurts". Visits without a pin show one at the middle of the reported area.

### Messages

The front-desk message thread answers standalone wait-time questions in English and Spanish. A configured Grok Bot routine triggers the reply, using the current visit's queue estimate. The app answers from the same data if the routine is unavailable. Other messages go to staff, and a waiting patient's urgent message re-flags their visit. Routes: `POST /api/patients/{id}/actions` with `action: "message"`, and `GET`/`POST /api/staff/patients/{id}/messages` (bearer tokens are rejected on POST).

For automated wait replies, set `GROKBOT_MESSAGES_WEBHOOK_URL` to a routine that handles `patient.wait_time_requested`. Have it send a `PATCH` to the supplied `callback_url` with bearer auth, `x-grokbot: messages`, and the original `Idempotency-Key` header. Echo `event` and `message_id` in the JSON body. The webhook shares the request ID, language and callback path. Maize reads the live estimate and renders the reply when the callback arrives.

### Flow optimizer

`lib/flow.ts` re-plans each clinic on every staff poll. It searches call orders for ESI 3–5 patients (every order up to 8 patients, local search above that), simulates each one forward with doctor and room assignment, and keeps the plan with the lowest urgency-weighted wait plus penalties for passing quoted estimates. Red flags and ESI 1–2 are locked first and re-checked by call-next on the server. The board's Flow plan panel and `/staff/flow` show the next call, why, the runner-up counterfactual, and the gain over first-come; patients see the live ETA; plan changes are logged as `flow.plan_updated`. `POST /api/rooms/call-next` accepts optional `patientId`, `roomId`, and `providerId`. The Rush hour drill adds synthetic waiting patients at Maize East.

### Grok connection and safety net

The staff board header shows whether Grok is linked (token, app URL, and both webhook URLs set) and when each workflow last answered (`GET /api/staff/grok-status`; never returns URLs or the token). If Grok accepts a webhook but has not called back within 60 seconds, `lib/grokWatchdog.ts` runs the same local fallback (patient stuck in `triaging`, or a completed visit with no summary draft) and logs `grok.timeout`. It runs on staff and patient reads, since Vercel has no background timer. A late Grok callback is then rejected (triage) or replays the stored result (discharge), so nothing is applied twice.

## Staff app (`/staff`)

Live board sorted by urgency, rooms, visit detail, after-visit summary, and follow-up.

## Workflows

### Workflow 1 (webhook on check-in)

Grok Bot triages (ESI 1–5), flags red flags, places the patient in the queue, and updates the status page.

The patient app is `/` (live wait and Check in), `/check-in` (name, date of birth, phone, reason, symptom checklist, pain scale, front/back body map), and `/patients/[id]` (polls until the visit moves).

`POST /api/patients/check-in` creates the patient at `checked_in`, writes `patient.checked_in`, sets `triaging`, then POSTs `GROKBOT_TRIAGE_WEBHOOK_URL` with `Idempotency-Key: patient.checked_in:{id}` and this body:

```json
{
  "event": "patient.checked_in",
  "idempotency_key": "patient.checked_in:{id}",
  "occurred_at": "2026-12-02T14:05:00-05:00",
  "callback_url": "https://<APP_BASE_URL>/api/patients/{id}",
  "patient": {
    "id": "{id}",
    "name": "Alex Rivera (synthetic)",
    "age": 34,
    "check_in_code": "MAIZE-1042",
    "symptoms": "Chest tightness. Symptoms: exertional chest pain. Pain 6/10.",
    "body_area": "chest",
    "body_view": "front",
    "status": "triaging",
    "arrived_at": "2026-12-02T14:05:00-05:00"
  }
}
```

If the URL is unset, the POST throws, or the routine returns a non-2xx status (including 401 and 5xx), `lib/triage.ts` runs so the patient does not stay in `triaging`. Grok calls back `PATCH /api/patients/{id}` with `Authorization: Bearer $GROKBOT_API_TOKEN`, `x-grokbot: triage`, and `Idempotency-Key`. The callback sets ESI, red flags, the status line, and `waiting` or `escalated`. A repeat of the same key is a no-op.

When `GROKBOT_TRIAGE_WEBHOOK_SECRET` is set, or `GROKBOT_WEBHOOK_SIGNING_SECRET` is set and the triage secret is empty, the outbound POST is signed. The body is serialized once. The header is `x-grokbot-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of t.rawBody>`. Discharge and scenario posts use `GROKBOT_DISCHARGE_WEBHOOK_SECRET` and `GROKBOT_SCENARIO_WEBHOOK_SECRET` the same way. With no secret, the POST is unsigned. Inbound callbacks that include `x-grokbot-signature` are checked with the same per-workflow secret, and `t` must be within 5 minutes. Check the format with `npx tsx scripts/check-webhook-signature.ts`.

`GET /api/patients/{id}` is what the status page polls. It returns `roomId` and `roomName`, queue place, wait minutes, and `avs` only after staff approve it.

`POST /api/admin/reset` with the same bearer token wipes the clinic and re-runs the seed. Vercel runs that seed only when the database has no rooms and no patients.

### Workflow 2 (webhook on discharge)

Grok Bot drafts a plain-language after-visit summary, sets the room to cleaning and then available, drafts instructions and a follow-up, and flags patients who report getting worse. Staff call the next patient.

## Planned stack

- Next.js (TypeScript, Tailwind, App Router) with patient and `/staff` route groups
- Prisma on Postgres (local Postgres or a Neon dev branch; Neon in production)
- Webhook POSTs to Grok Bot routines via `GROKBOT_*_WEBHOOK_URL` environment variables
- Grok Bot calls back PATCH endpoints with `Authorization: Bearer $GROKBOT_API_TOKEN`
- Local fallback logic when webhooks are unset

## Run locally

The app uses Postgres. Point `DATABASE_URL` at the pooled connection and `DIRECT_URL` at the direct one. On a Neon dev branch those are the two connection strings Neon shows (the pooled host contains `-pooler`). For a single local database, set both to the same URL.

Local Postgres:

```bash
docker run --name maize-postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=maize_urgent_care -p 5432:5432 -d postgres:16
```

From this folder (`maize-urgent-care/` is the app root):

```bash
npm i
cp .env.example .env
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

`prisma db seed` loads synthetic rooms (`room_syn_1`, `room_syn_2`, `room_syn_3`), providers (`prov_syn_lee`, `prov_syn_patel`), and waiting patients at ESI 2, 3, 4, and 5 (`pat_syn_alex` and the other `pat_syn_*` ids). Those ids are exported from `lib/seedIds.ts`.

Open http://localhost:3000 for the patient landing page and http://localhost:3000/staff for the staff shell. When a webhook URL is unset, that workflow uses its `lib/` fallback: `lib/triage.ts`, `lib/discharge.ts`, or `lib/scenario.ts`. Production still builds and serves the app in that mode.

`npm run build` is `prisma generate && next build`. Generate does not connect to a database. Vercel runs `vercel-build`, which migrates and seeds only when the database is empty.

## Deploy on Vercel

`vercel.json` sets the build to `prisma generate && prisma migrate deploy && tsx scripts/seed-if-empty.ts && next build`. In the Vercel project, set **Root Directory** to `maize-urgent-care`.

Nathan still has to:

1. Create a Neon Postgres database (and a dev branch if you want one for local work).
2. Set `DATABASE_URL` to the Neon **pooled** connection string and `DIRECT_URL` to the Neon **direct** connection string. Prisma uses `directUrl` for `migrate deploy`.
3. Set `APP_BASE_URL` (the public `https` origin, no trailing slash), `GROKBOT_TRIAGE_WEBHOOK_URL`, `GROKBOT_DISCHARGE_WEBHOOK_URL`, `GROKBOT_SCENARIO_WEBHOOK_URL`, and `GROKBOT_API_TOKEN`. Leave a webhook URL empty until that bot routine exists. If the routine requires a signature, set that workflow's `GROKBOT_*_WEBHOOK_SECRET`, or one shared `GROKBOT_WEBHOOK_SIGNING_SECRET`.
4. Point each Grok Bot callback at `${APP_BASE_URL}` plus the path in SPEC.md, with `Authorization: Bearer` set to `GROKBOT_API_TOKEN`.

Do not commit `.env` or live webhook URLs.
