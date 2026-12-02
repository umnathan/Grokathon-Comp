import { prisma } from "@/lib/db";
import { runDischargeFallback } from "@/lib/discharge";
import { appendEvent } from "@/lib/events";
import { runTriageFallback } from "@/lib/triage";

/** How long the app waits for Grok's callback before the local fallback takes over. */
export const GROK_TIMEOUT_MS = 60_000;

let lastSweep = 0;

/**
 * Safety net for live webhooks: a patient stuck in triage, or a completed visit
 * with no summary draft, after GROK_TIMEOUT_MS is handled by the same fallback
 * that runs when a webhook is unset. Runs on staff and patient reads (there is
 * no background timer on Vercel), at most every 10 s per server instance.
 * A late Grok callback is then rejected (triage) or replays the stored result
 * (discharge, same idempotency key), so nothing is applied twice.
 */
export async function rescueStalledGrokWork(): Promise<void> {
  const now = Date.now();
  if (now - lastSweep < 10_000) return;
  lastSweep = now;
  const cutoff = new Date(now - GROK_TIMEOUT_MS);

  try {
    const stuckTriage = await prisma.patient.findMany({
      where: { status: "triaging", updatedAt: { lt: cutoff } },
      select: { id: true, locationId: true },
      take: 20,
    });
    for (const patient of stuckTriage) {
      try {
        await runTriageFallback(patient.id);
        await appendEvent({
          type: "grok.timeout",
          actor: "system",
          patientId: patient.id,
          idempotencyKey: `grok.timeout:triage:${patient.id}`,
          payload: { workflow: "triage", waited_ms: GROK_TIMEOUT_MS, location_id: patient.locationId },
        });
      } catch (error) {
        console.error("Triage safety net failed", patient.id, error);
      }
    }

    const stuckDischarge = await prisma.visit.findMany({
      where: {
        avsDraft: null,
        patient: { status: "completed", updatedAt: { lt: cutoff, gt: new Date(now - 6 * 3600_000) } },
      },
      select: { patientId: true, patient: { select: { locationId: true } } },
      take: 20,
    });
    for (const visit of stuckDischarge) {
      try {
        await runDischargeFallback({ patientId: visit.patientId, idempotencyKey: `discharge:${visit.patientId}` });
        await appendEvent({
          type: "grok.timeout",
          actor: "system",
          patientId: visit.patientId,
          idempotencyKey: `grok.timeout:discharge:${visit.patientId}`,
          payload: { workflow: "discharge", waited_ms: GROK_TIMEOUT_MS, location_id: visit.patient.locationId },
        });
      } catch (error) {
        console.error("Discharge safety net failed", visit.patientId, error);
      }
    }
  } catch (error) {
    console.error("Grok safety net sweep failed", error);
  }
}

/** What staff need to see while linking the bots. Never returns URLs or the token. */
export async function grokStatus() {
  const [triageAnswer, dischargeAnswer, triageWaiting, timeouts] = await Promise.all([
    prisma.event.findFirst({ where: { actor: "grok_comp_bot_1", type: "triage.written" }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } }),
    prisma.event.findFirst({ where: { actor: "grok_comp_bot_2", type: { in: ["avs.drafted", "followup.reply"] } }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } }),
    prisma.patient.count({ where: { status: "triaging" } }),
    prisma.event.count({ where: { type: "grok.timeout", occurredAt: { gte: new Date(Date.now() - 24 * 3600_000) } } }),
  ]);
  const set = (name: string) => Boolean(process.env[name]?.trim());
  return {
    tokenSet: set("GROKBOT_API_TOKEN"),
    baseUrlSet: set("APP_BASE_URL"),
    triage: { webhookSet: set("GROKBOT_TRIAGE_WEBHOOK_URL"), lastAnswerAt: triageAnswer?.occurredAt.toISOString() ?? null, waitingNow: triageWaiting },
    discharge: { webhookSet: set("GROKBOT_DISCHARGE_WEBHOOK_URL"), lastAnswerAt: dischargeAnswer?.occurredAt.toISOString() ?? null },
    timeouts24h: timeouts,
    timeoutSeconds: GROK_TIMEOUT_MS / 1000,
  };
}
