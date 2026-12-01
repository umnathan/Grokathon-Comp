# Maize Urgent Care

Maize Urgent Care is an Autonomous Clinic Operations Agent. Grok watches the live clinic — patients, rooms, providers, waits, and tasks — and reevaluates whenever something changes. It updates wait estimates, sends operational messages to patients, and asks staff before it takes actions that need approval. It does not diagnose or recommend treatment.

## Planned structure

- **Patient app** — synthetic check-in, a live visit status page, and proactive updates
- **`/staff` app** — operational dashboard, Clinic Pulse, exceptions, and the audit log
- **Webhook workflows** — an operations loop and an exceptions / Clinic Pulse loop, with a local fallback when the webhook URLs are unset
- **`docs/`** — the data contract and the Grok Bot routine prompts
