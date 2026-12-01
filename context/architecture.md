# Shared architecture

Use this pattern for whichever idea the team picks, so two Grok Bots and Cursor agents can work in parallel without inventing a new stack each time.

## Stack

- **One Next.js app** (App Router, TypeScript, Tailwind) serves both fronts with route groups: customer (or patient) routes, and a `/staff` employee app. The rules require a customer app and an employee app, each with a front end and a back end; they do not have to be two separate deployments.
- **Prisma** for the database. **SQLite locally** so the app runs without a hosted database; **Postgres in production** (for example Neon) when a public URL is needed for webhook callbacks.
- **Auth (v1):** customers identified by email, a check-in code, or a booking id — no heavy account system required for the demo. Staff is a shared password on `/staff` once login is wired. Bot callbacks use a shared secret (Bearer token and/or a webhook secret header).
- **Host:** a public deploy (for example Vercel) once bots need a URL they can call back. Local prototypes used `localhost` and in-process fallbacks.
- **Built with Cursor**, with fresh code written after kickoff, per the rules.

Secrets belong in env vars, never in the repo. Typical names used in the prototypes: `DATABASE_URL`, `GROKBOT_*_WEBHOOK_URL`, `GROKBOT_API_TOKEN` or `WEBHOOK_SECRET`, `STAFF_PASSWORD`. Leave them unset in `.env.example`.

## Webhook contract

On create (new job, check-in, or booking), the app POSTs an event payload to a Grok Bot routine webhook. The bot runs the workflow end to end, then **calls back** a PATCH (or dedicated design/schedule) endpoint with the result, authenticated with a **Bearer token** (prototypes: `Authorization: Bearer $GROKBOT_API_TOKEN` when that env is set and the request includes an `x-grokbot` header).

If the webhook URL is **unset**, the app runs **local fallback logic** so the prototype and offline demos still work: design/quote, triage, assign, schedule, or reshuffle in `lib/`. The same screens and status machine are used either way.

Callbacks should be **idempotent** on the record id plus target status, so a retry does not duplicate work (two patients for one room, two queue slots, and so on). Append-only event logs help the demo and the writeup.

```mermaid
flowchart TB
  subgraph customers [Customer or patient app]
    C[Submit request]
    S[Status / quote / confirmation page]
  end

  subgraph staffapp [Staff app]
    B[Live board]
    A[Start / complete / override]
  end

  subgraph next [Next.js app]
    API[API routes]
    FB[Local fallback if webhook unset]
    DB[(Prisma: SQLite local, Postgres in prod)]
  end

  subgraph bots [Grok Bot routines]
    W1[Bot A — workflow 1]
    W2[Bot B — workflow 2]
  end

  C -->|POST create| API
  API --> DB
  API -->|webhook on create| W1
  API -.->|webhook unset| FB
  FB --> DB
  W1 -->|PATCH + Bearer token| API
  API --> S
  API --> B
  A -->|staff action| API
  API -->|webhook on accept, room ready, fail, or sick-out| W2
  W2 -->|PATCH + Bearer token| API
  API --> B
  API --> S
```

## Two-bot split

Two Grok Bots map cleanly onto the two required workflows and give the writeup two bot templates.

- **Bot A** owns the **customer-facing side** and **workflow 1** (print shop: design and quote; clinic: triage and queue; barbershop: assign and confirm).
- **Bot B** owns the **staff side** and **workflow 2** (print shop: printer queue and fulfillment; clinic: call-next, after-visit summary, follow-up; barbershop: reshuffle and waitlist).
- **Agree on the Prisma schema first**, then do not fight over it. Pick one owner for schema changes. Share the status machine and the callback payload shapes as the contract.
- One webhook is never handled by both bots. Routines stay on the bot that owns them.
- Humans own UI polish, the every-button pass, the demo video, the architecture / bot-template writeup, and (for the print shop) a physical print if the team goes that way.

This split was already used on the clinic prototype: one bot built check-in, the body picker, and triage; a second bot built the staff board, rooms, and the visit close-out.

## Status machines (for reference)

- **Print shop job:** `received` → `designing` → `quoted` → `accepted` → `queued` → `printing` → `ready_for_pickup` (plus `failed` requeue and `cancelled` before print).
- **Clinic visit / patient:** plan used `checked_in` → `triaging` → `waiting` → `called` → `in_progress` → `completed` (plus `escalated` and `left`). The prototype used `waiting` / `triaged` / `roomed` / `in_visit` / `completed`.
- **Barbershop booking:** `requested` → `confirmed` → `checked_in` → `in_chair` → `completed` (plus `no_show`, `cancelled`, `reschedule`).

Whichever idea is chosen, freeze the status strings in the schema before parallel work starts.

## Implementation notes

- Keep both front ends in one repo and one deploy, unless the team has a strong reason not to.
- Completeness is judged on every button working. Hide stretch features rather than shipping dead buttons.
- Do not push local prototype folders into this repository as-is. If the team picks an idea, scaffold or port it deliberately as the submission app, still built with Cursor, with a clean history.
- Webhooks need a public URL for the live Grok Bot path. Until then, local fallbacks are enough to click through a demo.
