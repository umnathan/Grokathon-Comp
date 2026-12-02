import { Prisma } from "@prisma/client";

import { DISCLAIMER, esiLabel } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { withIdempotency } from "@/lib/idempotency";

/** SPEC.md red-flag phrases for the local fallback. Matched case-insensitively. */
export const RED_FLAG_PHRASES = [
  "exertional chest pain",
  "trouble breathing",
  "sudden face or arm weakness",
  "severe bleeding",
  "fainting",
  "suicidal",
] as const;

export type TriageFallbackResult = {
  patientId: string;
  status: "waiting" | "escalated";
  esiLevel: 2 | 3;
  applied: boolean;
  replayed: boolean;
};

/**
 * Workflow 1 local fallback when `GROKBOT_TRIAGE_WEBHOOK_URL` is unset.
 * The patient must already be `triaging`. A red-flag phrase sets ESI 2 and
 * `escalated`. Otherwise ESI 3 and `waiting`. `esiSource` is `fallback`.
 * Does not publish an after-visit summary and does not call the next patient.
 */
export async function runTriageFallback(
  patientId: string,
): Promise<TriageFallbackResult> {
  const patient = await prisma.patient.findUnique({ where: { id: patientId } });
  if (!patient) {
    throw new Error(`Patient ${patientId} was not found.`);
  }

  const redFlags = findRedFlags(patient.symptoms);
  const escalate = redFlags.length > 0;
  const status = escalate ? "escalated" : "waiting";
  const esiLevel = escalate ? 2 : 3;
  const key = `triage.written:${patientId}:${status}`;

  const outcome = await withIdempotency(key, "triage", async () => {
    if (patient.status !== "triaging") {
      throw new Error(
        `Triage fallback only runs from triaging. ${patientId} is ${patient.status}.`,
      );
    }

    const label = esiLabel(esiLevel);
    const triageReason = escalate
      ? `${redFlags[0]} should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.`
      : "No red-flag phrase in the check-in. Queue as ESI 3. This is not a diagnosis.";
    const waitEstimateMin = escalate ? 10 : 25;
    const statusPageText = escalate
      ? `${label}. A clinician will review this promptly. ${DISCLAIMER}`
      : `${label}. Estimated wait about ${waitEstimateMin} minutes. ${DISCLAIMER}`;

    await prisma.patient.update({
      where: { id: patientId },
      data: {
        status,
        esiLevel,
        esiLevelOriginal: patient.esiLevelOriginal ?? esiLevel,
        esiSource: "fallback",
        esiLabel: label,
        isDiagnosis: false,
        redFlags,
        escalate,
        triageReason,
        recommendedRole: "physician",
        waitEstimateMin,
        statusPageText,
      },
    });

    if (redFlags.length > 0) {
      await prisma.redFlagAcknowledgement.createMany({
        data: redFlags.map((flag) => ({ patientId, flag })),
      });
    }

    const payload = {
      esi_level: esiLevel,
      esi_label: label,
      is_diagnosis: false,
      red_flags: redFlags,
      escalate,
      from_status: "triaging",
      to_status: status,
      reasoning: escalate
        ? `Local rules (Grok not used): the check-in matched the red-flag phrase "${redFlags[0]}", so the patient is escalated at ESI 2 for prompt review.`
        : "Local rules (Grok not used): no red-flag phrase matched the check-in, so the patient is queued at the default ESI 3.",
    } satisfies Prisma.InputJsonObject;

    await appendEvent({
      type: "triage.written",
      actor: "system",
      patientId,
      idempotencyKey: key,
      payload,
    });

    if (escalate) {
      await appendEvent({
        type: "patient.escalated",
        actor: "system",
        patientId,
        idempotencyKey: `patient.escalated:${patientId}`,
        payload: { red_flags: redFlags, esi_level: esiLevel },
      });
    }

    await appendEvent({
      type: "patient.status_page_updated",
      actor: "system",
      patientId,
      idempotencyKey: `patient.status_page_updated:${patientId}:${status}`,
      payload: { status_page_text: statusPageText },
    });

    return {
      patientId,
      status,
      esiLevel,
      applied: true,
      replayed: false,
    } satisfies TriageFallbackResult;
  });

  return { ...outcome.result, replayed: outcome.replayed };
}

export function findRedFlags(symptoms: string): string[] {
  const haystack = symptoms.toLowerCase();
  return RED_FLAG_PHRASES.filter((phrase) => haystack.includes(phrase));
}
