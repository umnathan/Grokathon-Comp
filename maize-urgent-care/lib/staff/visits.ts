import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { ApiError, replayStaffHeader, runStaffMutation, staffIdempotencyKey } from "@/lib/staff/http";
import { recordEvent } from "@/lib/staff/recordEvent";

export async function loadVisit(id: string) {
  const visit = await prisma.visit.findUnique({
    where: { id },
    include: {
      patient: { include: { tasks: { orderBy: { createdAt: "asc" } } } },
    },
  });
  if (!visit) return null;
  return serializeVisit(visit);
}

export async function editAvsDraft(options: {
  req: Request;
  visitId: string;
  body: Record<string, unknown>;
}) {
  const replay = await replayStaffHeader<ReturnType<typeof serializeVisit>>(options.req, options.body);
  if (replay) return replay;

  const avsDraft = options.body.avsDraft;
  if (typeof avsDraft !== "string" || avsDraft.trim() === "") {
    throw new ApiError(400, "invalid_body", "avsDraft is required.");
  }

  const visit = await prisma.visit.findUnique({ where: { id: options.visitId } });
  if (!visit) throw new ApiError(404, "not_found", `Visit ${options.visitId} was not found.`);
  if (visit.avsApprovedAt) {
    throw new ApiError(409, "already_approved", "The summary is already approved.");
  }
  if (visit.avsDraft === avsDraft) {
    const current = await loadVisit(visit.id);
    if (!current) throw new ApiError(404, "not_found", `Visit ${options.visitId} was not found.`);
    return { replayed: false, result: current };
  }

  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `avs.edited:${visit.id}:${visit.updatedAt.toISOString()}`,
  );
  return runStaffMutation(key, async () => {
    await prisma.$transaction(async (tx) => {
      await tx.visit.update({
        where: { id: visit.id },
        data: { avsDraft: avsDraft.trim() },
      });
      await recordEvent(tx, {
        type: "avs.edited",
        actor: "staff",
        patientId: visit.patientId,
        idempotencyKey: key,
        payload: { avs_draft: avsDraft.trim() },
      });
    });
    const fresh = await loadVisit(visit.id);
    if (!fresh) throw new ApiError(404, "not_found", `Visit ${options.visitId} was not found.`);
    return fresh;
  });
}

function serializeVisit(visit: Prisma.VisitGetPayload<{
  include: { patient: { include: { tasks: true } } };
}>) {
  return {
    id: visit.id,
    patientId: visit.patientId,
    patientName: visit.patient.name,
    avsDraft: visit.avsDraft,
    avsFinal: visit.avsFinal,
    avsApprovedAt: visit.avsApprovedAt?.toISOString() ?? null,
    avsApprovedBy: visit.avsApprovedBy,
    dischargeInstructions: visit.dischargeInstructions,
    followUpSuggestedAt: visit.followUpSuggestedAt?.toISOString() ?? null,
    followUpBookedAt: visit.followUpBookedAt?.toISOString() ?? null,
    gettingWorse: visit.gettingWorse,
    completedAt: visit.completedAt?.toISOString() ?? null,
    tasks: visit.patient.tasks.map((task) => ({
      id: task.id,
      type: task.type,
      status: task.status,
      title: task.title,
      rationale: task.rationale,
      recommendedAction: task.recommendedAction,
      expectedBenefit: task.expectedBenefit,
      requiresApproval: task.requiresApproval,
      payload: task.payload,
      decidedBy: task.decidedBy,
      decisionNote: task.decisionNote,
    })),
  };
}
