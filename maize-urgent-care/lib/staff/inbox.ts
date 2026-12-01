import type { TaskStatus } from "@prisma/client";

import { prisma } from "@/lib/db";
import { findMaizeLocation } from "@/lib/locations";
import { patientsAwaitingReply } from "@/lib/messages";
import { LIVE_BOARD_STATUSES, unacknowledgedFlags, asStringArray } from "@/lib/staff/boardOrder";

/** Grok's proposals that need a human decision, newest first. */
export async function listTasks(status: TaskStatus | "all" = "pending", locationId?: string) {
  const tasks = await prisma.task.findMany({
    where: {
      ...(status === "all" ? {} : { status }),
      ...(locationId ? { patient: { locationId } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { patient: { select: { id: true, name: true, locationId: true, esiLevel: true, checkInCode: true, status: true } } },
  });
  return tasks.map((task) => ({
    id: task.id,
    type: task.type,
    status: task.status,
    requiresApproval: task.requiresApproval,
    title: task.title,
    rationale: task.rationale,
    recommendedAction: task.recommendedAction,
    expectedBenefit: task.expectedBenefit,
    payload: task.payload,
    createdBy: task.createdBy,
    decidedBy: task.decidedBy,
    decisionNote: task.decisionNote,
    decidedAt: task.decidedAt?.toISOString() ?? null,
    createdAt: task.createdAt.toISOString(),
    patient: task.patient
      ? { ...task.patient, locationName: findMaizeLocation(task.patient.locationId)?.name.en ?? task.patient.locationId }
      : null,
  }));
}

/** Badge counts for the staff nav. */
export async function staffCounts(locationId?: string) {
  const live = await prisma.patient.findMany({
    where: { status: { in: [...LIVE_BOARD_STATUSES] }, ...(locationId ? { locationId } : {}) },
    select: { id: true, redFlags: true, redFlagAcks: { select: { flag: true, acknowledgedAt: true } } },
  });
  const redFlags = live.filter((row) =>
    unacknowledgedFlags(asStringArray(row.redFlags), row.redFlagAcks).length > 0,
  ).length;
  const [approvals, waiting] = await Promise.all([
    prisma.task.count({ where: { status: "pending", ...(locationId ? { patient: { locationId } } : {}) } }),
    patientsAwaitingReply(live.map((row) => row.id)),
  ]);
  return { redFlags, approvals, messages: waiting.size };
}
