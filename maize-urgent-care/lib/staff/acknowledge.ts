import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import {
  ApiError,
  replayStaffHeader,
  requireString,
  runStaffMutation,
  staffIdempotencyKey,
} from "@/lib/staff/http";

export type AcknowledgeResult = {
  patientId: string;
  flag: string;
  acknowledgedBy: string;
  acknowledgedAt: string;
  escalateAcknowledgedAt: string | null;
  escalateAcknowledgedBy: string | null;
};

export async function acknowledgeRedFlag(options: {
  req: Request;
  patientId: string;
  body: Record<string, unknown>;
}): Promise<{ replayed: boolean; result: AcknowledgeResult }> {
  const replay = await replayStaffHeader<AcknowledgeResult>(options.req, options.body);
  if (replay) return replay;

  const flag = requireString(options.body, "flag", "flag");
  const acknowledgedBy = requireString(
    options.body,
    "acknowledgedBy",
    "acknowledgedBy",
  );
  if (acknowledgedBy.length > 120) {
    throw new ApiError(400, "invalid_body", "acknowledgedBy must be 120 characters or fewer.");
  }

  const patient = await prisma.patient.findUnique({
    where: { id: options.patientId },
    select: { id: true },
  });
  if (!patient) {
    throw new ApiError(404, "not_found", `Patient ${options.patientId} was not found.`);
  }

  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `redflag.acknowledged:${options.patientId}:${flag}`,
  );

  return runStaffMutation(key, async () => {
    const now = new Date();
    const claimed = await prisma.redFlagAcknowledgement.updateMany({
      where: { patientId: options.patientId, flag, acknowledgedAt: null },
      data: { acknowledgedBy, acknowledgedAt: now },
    });

    const row = await prisma.redFlagAcknowledgement.findUnique({
      where: { patientId_flag: { patientId: options.patientId, flag } },
    });
    if (!row?.acknowledgedAt || !row.acknowledgedBy) {
      if (claimed.count > 0) {
        throw new ApiError(500, "internal_error", "Red flag acknowledgement did not save.");
      }
      throw new ApiError(404, "not_found", "Red flag was not found for this patient.");
    }

    const open = await prisma.redFlagAcknowledgement.count({
      where: { patientId: options.patientId, acknowledgedAt: null },
    });

    if (open === 0) {
      const current = await prisma.patient.findUnique({
        where: { id: options.patientId },
        select: { escalateAcknowledgedAt: true },
      });
      if (current && !current.escalateAcknowledgedAt) {
        await prisma.patient.update({
          where: { id: options.patientId },
          data: {
            escalateAcknowledgedAt: row.acknowledgedAt,
            escalateAcknowledgedBy: row.acknowledgedBy,
          },
        });
      }
    }

    const fresh = await prisma.patient.findUnique({
      where: { id: options.patientId },
      select: { escalateAcknowledgedAt: true, escalateAcknowledgedBy: true },
    });

    await appendEvent({
      type: "redflag.acknowledged",
      actor: "staff",
      patientId: options.patientId,
      idempotencyKey: key,
      occurredAt: row.acknowledgedAt,
      payload: {
        flag,
        acknowledged_by: row.acknowledgedBy,
        acknowledged_at: row.acknowledgedAt.toISOString(),
      },
    });

    return {
      patientId: options.patientId,
      flag,
      acknowledgedBy: row.acknowledgedBy,
      acknowledgedAt: row.acknowledgedAt.toISOString(),
      escalateAcknowledgedAt: fresh?.escalateAcknowledgedAt?.toISOString() ?? null,
      escalateAcknowledgedBy: fresh?.escalateAcknowledgedBy ?? null,
    };
  });
}
