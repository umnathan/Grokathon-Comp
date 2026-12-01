# Idea: AI print shop (Layerline)

A custom fabrication shop. Someone describes a part in plain English — for example, "bracket to mount my GoPro on a bike handlebar, 32mm bar" — and the shop writes parametric CAD (OpenSCAD), renders a 3D preview, checks that the part is printable, estimates filament and print time, quotes a price, and queues the job. No human designer is in the loop. Photo upload of a broken part is a stretch goal, not the first demo path.

This is a real service business (custom fabrication), not a chatbot wrapper. Existing print bureaus usually start from a finished STL or a human CAD pass. The product here is skipping that designer: prompt to printable part to a staff queue. The demo moment is a live prompt becoming a spinning 3D model and a quote, and a physical print of that part before judging is a strong closer.

**Current lean:** this is the idea the repo owner currently favors for expansion room (design, engineering, manufacturing, marketplace) and for a hardware-crowd demo. It is not a final team decision.

## The two workflows

### Workflow 1 — Design and quote

Triggered when a customer submits a new part request.

1. The app creates a job in `designing` and POSTs `{ event: "job.created" }` to the design webhook (or runs local fallback if the webhook is unset).
2. The design bot (or fallback) maps the prompt onto a parametric template, parses sizes such as `32mm`, writes OpenSCAD, and runs `openscad -o part.stl`.
3. It measures volume and bounding box, runs a simple printability check, estimates filament and print time, and PATCHes the quote and file URLs back.
4. The customer sees a spinning STL, a breakdown, and Accept or Cancel.

Planned upgrade path: freeform OpenSCAD when the prompt does not match a template; a "request changes" loop that stores a revision note, sets `needs_revision`, and re-fires the same webhook.

### Workflow 2 — Schedule and fulfill

Triggered when the customer accepts a quote, and again if staff marks a print failed.

1. The app POSTs to the schedule webhook (or runs local fallback).
2. The scheduling bot picks an online printer whose bed fits the bounding box, slots the job after the last queued end time using the print-time estimate, and PATCHes `assigned_printer_id`, `scheduled_start`, `scheduled_end`, and status `queued`.
3. The job appears on the staff queue board.
4. Staff can start the print, mark it failed (requeue / reschedule), or mark it done (`ready_for_pickup`, with an in-app customer notification). Email or SMS is stretch; the demo can stay in-app.

## Screens

### Customer

| Screen | Actions | Notes |
| --- | --- | --- |
| Home / new request | Get a quote | Prompt, material, quantity. Photo upload is stretch. |
| My jobs | View job, New request | Listed by the email used on the request. No heavy accounts in v1. |
| Quote and preview | Accept quote, Cancel, Reset camera, Request changes (stretch) | Orbit the STL. Show quote breakdown and printability notes. |
| Job status | View quote, Cancel if not yet printing | Timeline through ready for pickup, or failed. |

### Staff

| Screen | Actions | Notes |
| --- | --- | --- |
| Login | Sign in | Shared staff password. Not wired in the local prototype. |
| Queue board | Open job, Start print, Mark failed, Mark done | These four actions must work in a demo. |
| Job detail | Start, fail, done, Reprint, Override printer | Preview, SCAD source, quote, printability notes. |
| Printers | Add printer, Set online / offline | Name, bed size, status. |

## Data model

Status machine: `received` → `designing` → `quoted` → `accepted` → `queued` → `printing` → `ready_for_pickup`. Stretch: `quoted` → `needs_revision` → `designing`. `failed` from `queued` or `printing` returns to `queued` after a reschedule. `cancelled` is allowed before print starts.

### `jobs`

`id`, `customer_name`, `customer_email`, `prompt`, `photo_url` (stretch), `material`, `quantity`, `status`, `template`, `scad_source`, `stl_url`, `preview_png_url`, `bbox_x_mm`, `bbox_y_mm`, `bbox_z_mm`, `volume_cm3`, `printable`, `printability_notes`, `filament_g`, `print_time_min`, `quote_cents`, `quote_breakdown` (JSON), `design_approved`, `assigned_printer_id`, `scheduled_start`, `scheduled_end`, `created_at`, `updated_at`.

### `printers`

`id`, `name`, `model`, `bed_x_mm`, `bed_y_mm`, `bed_z_mm`, `status` (`online`, `offline`, `busy`).

### `job_events`

Append-only log: `id`, `job_id`, `type`, `message`, `actor`, `created_at`.

## API and webhooks

Callbacks should be authenticated (prototype uses a Bearer token on bot PATCHes when `GROKBOT_API_TOKEN` is set and the request includes an `x-grokbot` header; the written plan also described a shared `X-Webhook-Secret`). Callbacks should be idempotent on `job_id` plus target status. Do not inline STL bytes in JSON; upload files and store URLs.

| Method | Path | Who | Does |
| --- | --- | --- | --- |
| `POST` | `/api/jobs` | Customer | Create job, set designing, fire design webhook or local fallback |
| `GET` | `/api/jobs` | Customer | List jobs for that email |
| `GET` | `/api/jobs/:id` | Customer | Job, quote, file URLs, events |
| `POST` | `/api/jobs/:id/accept` | Customer | Set accepted, fire schedule webhook |
| `POST` | `/api/jobs/:id/cancel` | Customer | Cancel if not yet printing |
| `POST` | `/api/jobs/:id/revisions` | Customer | Stretch: store a change note and re-fire design |
| `GET` | `/api/staff/jobs` | Staff | Queue board data |
| `PATCH` | `/api/staff/jobs/:id` | Staff | Start, fail, done, reprint, override printer |
| `PATCH` | `/api/jobs/:id/design` | Bot 1 | Quote, metrics, file URLs, printable flag |
| `PATCH` | `/api/jobs/:id/schedule` | Bot 2 | Printer, slot, queued or rescheduled |

Outbound design webhook shape:

```json
{
  "event": "job.created",
  "job_id": "job_123",
  "prompt": "bracket to mount my GoPro on a bike handlebar, 32mm bar",
  "material": "PLA",
  "quantity": 1,
  "bed_mm": [256, 256, 256],
  "callback_url": "https://<app>/api/jobs/job_123/design"
}
```

Accept and fail events use the same shape with `event` set to `job.accepted` or `job.failed`. Env names used in the prototype: `GROKBOT_DESIGN_WEBHOOK_URL`, `GROKBOT_SCHEDULE_WEBHOOK_URL`.

## Quote assumptions (labeled, adjustable)

All rates are assumptions, not measured shop costs:

- PLA density 1.24 g/cm³, about 15% infill plus a shell factor, 8% waste
- Filament **$0.025/g** (from a $25/kg PLA spool)
- Machine time **$10/hour**
- Handling **$2** per job
- Markup **2.0×** (about 50% gross margin)
- Minimum quote **$15**
- Print time is a volume + height heuristic, not a full slicer

Formula: `quote = max(minimum, (grams × rate_g + hours × rate_m + handling) × markup)`.

Worked example from the plan (50 g and 2 hours): filament $1.25 + machine $20 + handling $2 = $23.25 cost, quoted $46.50 at 2.0×. The local prototype's GoPro / 32 mm handlebar demo quoted **9.4 g, 47 minutes, $20.14** from the real mesh, not from that 50 g example.

## What the prototype already does

A local Next.js prototype named **Layerline** was built to test the idea. It is not in this GitHub repository.

- One Next.js app (TypeScript, Tailwind, App Router) with Prisma and SQLite
- Customer routes at `/` and `/describe`; staff queue at `/staff`
- **Real OpenSCAD** on the machine: the prompt is mapped onto one of **five parametric templates** (handlebar clamp mount, wall hook, cable clip, box with lid, phone stand), sizes like `32mm` are parsed, and `openscad` renders an STL
- Spinning 3D preview with **react-three-fiber** and an STL loader
- Printability checks (compile success, non-zero volume, bounding box vs printer bed; wall / overhang notes are best-effort, not a full mesh analysis)
- Quote with the labeled assumptions above
- Staff printer queue: approve design, start print, mark failed (requeues), mark done (in-app notify)
- Three seeded printers (Prusa MK4, Bambu X1C, Ender 3 V3)
- Local fallback for both workflows when webhook URLs are unset

A typed prompt of "GoPro mount for a 32mm bike handlebar" produced an actual 32 mm handlebar clamp, a spinning model, and the quote noted above.

## Gaps

- CAD is template-only, not freeform AI-written OpenSCAD
- No photo-of-broken-part upload
- No live "make it 2 mm thicker" revision loop
- Printability and print time are simple rules / heuristics, not a real slicer or auto-orient
- No staff login, no public deploy, no object storage for assets (local files)
- No email / SMS, no shipping, no payments
- Prototype code lives only on the local build machine, not in this repo

## Expansion ideas

- Freeform AI-written CAD beyond the five templates
- Photo upload of a broken part
- Live revision loop ("make it 2 mm thicker") with the model updating in place
- Real printability analysis, supports, and auto-orienting the part
- Material recommendations (for example, PETG for outdoor parts) and strength estimates
- A real slicer for exact time and filament
- Multiple printers and materials, and batching jobs onto one bed
- Camera-based failure detection
- Dynamic pricing
- A design marketplace where saved designs become products others can reorder
- Bulk / B2B orders
- Shipping
