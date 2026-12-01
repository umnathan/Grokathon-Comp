# Project context

**For AI agents: start here.**

This folder is the team's shared brief for the AIET x SpaceXSI Grokathon ("Automate a Business"). Three clickable local prototypes have already been explored — an AI print shop (Layerline), an urgent-care front desk (Maize Urgent Care), and a barbershop booking service (Fade Lab) — but nothing has been chosen as the final entry, and none of that prototype code is in this repository yet. The repo owner ([umnathan](https://github.com/umnathan)) currently leans toward the print shop as the idea with the most room to expand (design, engineering, manufacturing, and a marketplace, plus a live 3D-to-physical demo). The clinic is a close second when regulatory concerns are set aside, since this is a theoretical / demo product and the clinic has a lot of workflow surface area. The barbershop is a solid, complete shape but tops out faster because it is mostly scheduling. Read the idea briefs, then [`architecture.md`](architecture.md), before scaffolding anything. If you add code, keep it in this repo's app — do not assume a prototype checkout is present.

## Current status

- **Deadline:** Wednesday, December 2, 2026 at midnight Eastern Time.
- **Repo:** public, default branch `main`. This context folder is documentation only.
- **Decision:** idea not locked. Discuss with the team before committing to one product.
- **Prototypes:** built locally as standalone Next.js apps to compare ideas. They are reference material, not the submission codebase.
- **Bots and Cursor:** two Grok Bots can split work (customer side + workflow 1 vs staff side + workflow 2) after agreeing on the schema. Cursor should be used for the actual app, because the rules require the project to be built with Cursor.

## Contents

| File | What it is |
| --- | --- |
| [hackathon-rules.md](hackathon-rules.md) | Official rules, judging, and submission requirements |
| [architecture.md](architecture.md) | Shared app pattern, webhooks, and the two-bot split |
| [ideas/print-shop.md](ideas/print-shop.md) | Layerline — AI print shop |
| [ideas/clinic-front-desk.md](ideas/clinic-front-desk.md) | Maize Urgent Care — AI front desk |
| [ideas/barbershop.md](ideas/barbershop.md) | Fade Lab — AI barbershop booking |

## How to use this folder

1. Read the rules so any design still has a customer app, an employee app, and two webhook-triggered Grok Bot workflows run end to end.
2. Skim all three idea briefs, including what the prototype already does and what is still missing.
3. Follow the shared architecture unless the team agrees to change it.
4. Agree on the Prisma schema before two bots or agents start writing routes in parallel.
5. Do not commit secrets, webhook tokens, or real customer / patient data. The prototypes used clearly labeled synthetic names and local SQLite.
