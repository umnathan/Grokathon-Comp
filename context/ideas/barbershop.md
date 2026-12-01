# Idea: Barbershop booking (Fade Lab)

An AI-run barbershop front desk. Clients book a chair from their phone, describe the look they want, and land on a live confirmation. Staff get a day schedule board with one column per barber and can check people in, start a cut, complete it, mark no-shows, or mark a barber out sick. When the floor is disrupted, a second workflow reshuffles remaining bookings and can offer a freed chair to the waitlist.

This is a complete, easy-to-explain service, but it is mostly scheduling — a space many existing apps already cover — so it likely has less room to grow than the print shop or the clinic. It has not been chosen as the final entry.

## The two workflows

### Workflow 1 — Assign and confirm

Triggered when a customer submits a booking request.

1. `/book` is a five-step flow: pick a service, describe the look, optionally pick a barber or first available, choose an open slot, and confirm.
2. `POST /api/bookings` creates the row as `requested` and either POSTs `{ event: "booking.requested", booking }` to the assign webhook, or runs a local fallback.
3. The assign bot (or `lib/assign.ts`) picks the best free barber (specialty, then lightest day), confirms the slot, and writes a confirmation message.
4. `/book/[id]` shows status, barber, time, the confirmation text, a waitlist toggle ("notify me if an earlier chair opens"), and cancel.

In the prototype, confirmation texts are simulated in-app, not sent as real SMS.

### Workflow 2 — Reshuffle

Triggered when a barber is marked sick, or a booking is marked no-show or cancelled.

1. The app POSTs `{ event: "floor.disrupted", reason, barber or booking, date }` to the reshuffle webhook, or runs a local fallback.
2. The bot reassigns remaining clients to a free chair (same time first, then later today) or flags them as needing a new time.
3. Any freed slot can be offered to someone on the waitlist, with another simulated notification.

## Screens

### Customer

| Step / screen | What happens |
| --- | --- |
| 1. Service | Fade, cut + beard, kids cut, color — each with a price and duration (seeded). |
| 2. Look | Style chips and/or plain words (`styleNotes`, `styleChips`). |
| 3. Barber | A specific barber or first available. |
| 4. Time | Open slots for the service, date, and optional barber. |
| 5. Confirm | Name and submit. |
| Confirmation | Status, assigned barber and time, simulated text, waitlist toggle, cancel. |

### Staff

`/staff` is today's floor: a column per barber, 15-minute time rows from 9 AM–7 PM ET, and booking cards with real actions.

- **Check in**, **Start**, **Complete**, and **No-show**
- **Out sick** / **Mark available** on a barber
- Board loads bookings for the selected date

## Data model

### `Barber`

`id`, `name`, `specialty`, `initials`, `status` (`available` or `sick`).

### `Service`

`id`, `slug`, `name`, `minutes`, `priceCents`, `blurb`.

### `Booking`

`id`, `customerName`, `phone`, `serviceId`, `barberId`, `preferredBarberId`, `styleNotes`, `styleChips`, `startsAt`, `endsAt`, `status`, `waitlist`, `assignedBy`, `notifyText`, timestamps.

Booking statuses: `requested` | `confirmed` | `checked_in` | `in_chair` | `completed` | `no_show` | `cancelled` | `reschedule`.

The prototype seed loads four barbers, four services, and a full synthetic day (plus one booking the next day). Names are clearly labeled as demo data.

## API and webhooks

| Method | Path | Does |
| --- | --- | --- |
| `GET` | `/api/services` | List services |
| `GET` | `/api/barbers` | List barbers |
| `GET` | `/api/slots` | Open slots for a service, date, and optional barber |
| `POST` | `/api/bookings` | Create a request, then fire the assign webhook or local fallback |
| `GET` | `/api/bookings` | Bookings for a date (staff board) |
| `GET` | `/api/bookings/:id` | One booking, used by the confirmation page poll |
| `PATCH` | `/api/bookings/:id` | Status, waitlist, or bot assignment fields. Bearer token required on bot callbacks when the token env is set and `x-grokbot` is present. |
| `PATCH` | `/api/barbers/:id` | `{ status: "sick" \| "available" }`, then reshuffle when sick |

Env names: `GROKBOT_ASSIGN_WEBHOOK_URL`, `GROKBOT_RESHUFFLE_WEBHOOK_URL`, optional `GROKBOT_API_TOKEN`.

## What the prototype already does

A local Next.js prototype named **Fade Lab** was built to test the idea. It is not in this GitHub repository.

- One Next.js app (TypeScript, Tailwind, App Router) with Prisma and SQLite
- Five-step customer booking at `/book`
- Staff board at `/staff` with one column per barber and working floor actions
- Local assign fallback picks a barber and slot and writes a simulated confirmation text
- Local reshuffle fallback reassigns or waitlists when a barber is out sick or a booking is a no-show / cancel
- Both workflows can be pointed at Grok Bot webhooks later without changing the screens

## Gaps

- Notifications are simulated, not real SMS or email
- No customer accounts, payments, or deposits
- No staff login
- No public deploy
- Limited expansion beyond scheduling, inventory of products, memberships, or multi-location
- Prototype code is local only, not in this repo

## Expansion ideas

- Real SMS / email confirmations and waitlist offers
- Deposits and no-show fees
- Memberships, retail product add-ons, and rebooking
- Multi-location shops and walk-in kiosks
- Style photos or reference uploads
- Recurring appointments

These are narrower than the print shop or clinic expansion lists, which is why this idea is the third option if the team wants a long runway after the hackathon.
