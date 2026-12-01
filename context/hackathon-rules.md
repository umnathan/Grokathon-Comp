# Hackathon rules

Source: official AIET x SpaceXSI Grokathon build instructions ("Build Instructions"), shared with the team at kickoff.

## Event

- **Name:** AIET x SpaceXSI Grokathon
- **Theme:** Automate a Business
- **Kickoff session:** Monday, November 30, 2026, 5–7 PM ET, Tauber Colloquium, 6th floor, Ross School of Business
- **Team deadline (this entry):** Wednesday, December 2, 2026 at midnight ET
- **Teams:** up to 4 people
- **Pitch of the event:** build an AI-native service company — an agentic system that runs a small service business, with Grok Bot directing the work. No team or idea was required coming in.

## What to build

The app needs all four of these:

1. **Two interfaces.** A customer-facing app and an employee-facing app, each with a front end and a back end.
2. **Two full workflows.** Grok Bot runs each one end to end, triggered by webhooks from the apps. Example from the brief: a sales inquiry from first message to a booked job.
3. **Built with Cursor.** The whole app must be built with Cursor.
4. **Fresh code only.** All code must be written after the competition starts.

The official example was "Maize Air," a made-up HVAC company, with Grok Bot as the office manager:

1. A customer submits a repair request on the customer app (for example, "furnace stopped working, house is 55 degrees").
2. That form fires a webhook to Grok Bot.
3. Grok Bot triages the request (no heat in winter = urgent) and creates a job.
4. The job shows up on the crew board (the employee app).
5. Grok Bot schedules a technician (for example, POST the job with status, tech name, and time).
6. The crew board updates with the scheduled tech and time.

That is the required shape: customer app, employee app, and two Grok Bot workflows triggered by webhooks.

## Getting started (from the brief)

1. Open Cursor and start a new project. All code has to be written after kickoff, in Cursor.
2. Webhook tips from the brief (keep it simple):
   - Expose a POST endpoint on the app that Grok Bot can call, or that can call Grok Bot.
   - Give Grok Bot the webhook URL, or set up a Grok Bot routine with a webhook trigger.
   - Start with one clear trigger (new customer request, new job, and so on) and one clear action (create a job, schedule a tech, update the board).

## Example business ideas from the brief

Theme: Automate a Business. Teams may use one of these or pick their own.

- Laundromat — book pickups, dispatch staff, and update customers on their orders.
- Mechanic — turn a repair inquiry into a quote and a booked appointment.
- HVAC — take service requests and schedule technicians to jobs.
- More ideas listed: car wash, dry cleaner, vending machine network, fast food restaurant, landscaping, house cleaning.

This team explored a print shop, an urgent-care front desk, and a barbershop instead. See [`ideas/`](ideas/).

## Scoring

Judged on business + technical merit.

- **Business:** feasibility and efficacy of the business.
- **Technical:** functionality, architecture, Grok Bot usage, UI/UX, and completeness (every button works).

## Submission

Submit:

- A short **demo video of the two workflows**
- A **writeup of the bot templates and architecture**

The official submission link was listed as pending in the kickoff doc.

## Prizes (from the brief)

- Winning team: 3 months of X Super for each member of the winning team.
- Everyone who builds: 1 month of X Premium for every participant.
