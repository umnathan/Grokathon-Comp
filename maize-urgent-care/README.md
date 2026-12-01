# Maize Urgent Care

Maize Urgent Care is an AI-run urgent care front desk for the AIET x SpaceXSI Grokathon (theme: Automate a Business). Deadline: Wednesday, December 2, 2026 at midnight ET.

**Doctors treat patients. Grok Bot runs everything else.**

## Contract

Humans and both Grok Bots build against [SPEC.md](SPEC.md). That file is the source of truth for the data model, status strings, events, webhooks, and what Grok may do without staff approval.

## Patient app

Phone check-in with a tap-where-it-hurts body map (`react-body-highlighter`), smart symptom questions, and a live status page (place in line, wait, room ready).

## Staff app (`/staff`)

Live board sorted by urgency, rooms, visit detail, after-visit summary, and follow-up.

## Workflows

### Workflow 1 (webhook on check-in)

Grok Bot triages (ESI 1–5), flags red flags, places the patient in the queue, and updates the status page.

### Workflow 2 (webhook on discharge)

Grok Bot drafts a plain-language after-visit summary, sets the room to cleaning and then available, drafts instructions and a follow-up, and flags patients who report getting worse. Staff call the next patient.

## Planned stack

- Next.js (TypeScript, Tailwind, App Router) with patient and `/staff` route groups
- Prisma (SQLite locally, Postgres/Neon on Vercel in production)
- Webhook POSTs to Grok Bot routines via `GROKBOT_*_WEBHOOK_URL` environment variables
- Grok Bot calls back PATCH endpoints with `Authorization: Bearer $GROKBOT_API_TOKEN`
- Local fallback logic when webhooks are unset

## Run locally

From this folder (`maize-urgent-care/` is the app root):

```bash
npm i
cp .env.example .env
npx prisma migrate dev
npx prisma db seed
npm run dev
```

Open http://localhost:3000 for the patient landing page and http://localhost:3000/staff for the staff shell. Webhook URLs start unset, so Workflow 1 uses `lib/triage.ts`. `lib/discharge.ts` and `lib/scenario.ts` are typed stubs for Grok Comp Bot 2.

The seed loads synthetic rooms (`room_syn_1`, `room_syn_2`, `room_syn_3`), providers (`prov_syn_lee`, `prov_syn_patel`), and waiting patients at ESI 2, 3, 4, and 5 (`pat_syn_alex` and the other `pat_syn_*` ids). Those ids are exported from `lib/seedIds.ts`.

## Deploy on Vercel

`vercel.json` sets the Next.js build to `prisma generate && next build`. In the Vercel project, set **Root Directory** to `maize-urgent-care`.

Nathan still has to:

1. Create a Neon Postgres database and copy its connection string.
2. In `prisma/schema.prisma`, change the datasource `provider` from `sqlite` to `postgresql`. The committed migration is SQLite dialect, so it will not apply to Neon. After the provider change, create a Postgres migration (`npx prisma migrate dev --name init-postgres`) against Neon, or run `npx prisma db push` for the demo, and commit that Postgres migration.
3. Set these env vars on Vercel: `DATABASE_URL` (Neon string), `APP_BASE_URL` (the public `https` origin, no trailing slash), `GROKBOT_TRIAGE_WEBHOOK_URL`, `GROKBOT_DISCHARGE_WEBHOOK_URL`, `GROKBOT_SCENARIO_WEBHOOK_URL`, and `GROKBOT_API_TOKEN`. Leave a webhook URL empty until that bot routine exists.
4. Point each Grok Bot callback at `${APP_BASE_URL}` plus the path in SPEC.md, with `Authorization: Bearer` set to `GROKBOT_API_TOKEN`.

Do not commit `.env`, the SQLite file, or live webhook URLs.
