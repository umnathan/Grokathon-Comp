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

## Getting started

Project code goes in this folder.
