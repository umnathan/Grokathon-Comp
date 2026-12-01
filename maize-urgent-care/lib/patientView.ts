import { PatientStatus } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { summarizeLocationQueues } from "@/lib/locations";
import { awaitingStaffReply, loadThread } from "@/lib/messages";
import { computeFlowPlan, patientEta } from "@/lib/flow";

const QUEUE_STATUSES: PatientStatus[] = ["waiting", "escalated"];

const TIMELINE: { status: PatientStatus; label: string }[] = [
  { status: "checked_in", label: "Checked in" },
  { status: "triaging", label: "Reviewing" },
  { status: "waiting", label: "In line" },
  { status: "called", label: "Called" },
  { status: "in_progress", label: "With a clinician" },
  { status: "completed", label: "Visit finished" },
];

type QueueRow = {
  id: string;
  status: PatientStatus;
  escalate: boolean;
  escalateAcknowledgedAt: Date | null;
  esiLevel: number | null;
  arrivedAt: Date;
};

function queueSort(a: QueueRow, b: QueueRow): number {
  const group = (row: QueueRow) => {
    if (row.escalate && !row.escalateAcknowledgedAt) return 0;
    if (row.escalate) return 1;
    return 2;
  };
  const groupDelta = group(a) - group(b);
  if (groupDelta !== 0) return groupDelta;
  const esiDelta = (a.esiLevel ?? 99) - (b.esiLevel ?? 99);
  if (esiDelta !== 0) return esiDelta;
  return a.arrivedAt.getTime() - b.arrivedAt.getTime();
}

export async function loadPatientStatus(id: string) {
  const patient = await prisma.patient.findUnique({
    where: { id },
    include: { room: true, visit: true },
  });
  if (!patient) return null;

  const queue = await prisma.patient.findMany({
    where: { locationId: patient.locationId, status: { in: QUEUE_STATUSES } },
    select: {
      id: true,
      status: true,
      escalate: true,
      escalateAcknowledgedAt: true,
      esiLevel: true,
      arrivedAt: true,
    },
  });
  queue.sort(queueSort);
  const index = queue.findIndex((row) => row.id === patient.id);
  const queuePosition = index === -1 ? null : index + 1;

  const feedbackSubmitted = Boolean(await prisma.event.findUnique({where:{idempotencyKey:"patient.feedback:"+id},select:{id:true}}));
  const approved = Boolean(patient.visit?.avsApprovedAt && patient.visit.avsFinal);
  const timeline = buildTimeline(patient.status);
  const messages = await loadThread(patient.id);
  const liveEtaMin = queuePosition != null ? await patientEta(patient.id, patient.locationId).catch(() => null) : null;

  return {
    id: patient.id,
    locationId: patient.locationId,
    feedbackSubmitted,
    name: patient.name,
    checkInCode: patient.checkInCode,
    arrivedAt: patient.arrivedAt.toISOString(),
    summaryApprovedAt: approved ? patient.visit?.avsApprovedAt?.toISOString() ?? null : null,
    status: patient.status,
    esiLevel: patient.esiLevel,
    esiLabel: patient.esiLabel,
    statusPageText: patient.statusPageText,
    waitEstimateMin: patient.waitEstimateMin,
    queuePosition,
    roomId: patient.roomId,
    roomName: patient.room?.name ?? null,
    avs: approved ? patient.visit?.avsFinal ?? null : null,
    dischargeInstructions: approved
      ? patient.visit?.dischargeInstructions ?? null
      : null,
    followUpBookedAt: patient.visit?.followUpBookedAt?.toISOString() ?? null,
    disclaimer: DISCLAIMER,
    timeline,
    reviewing: patient.status === "triaging",
    liveEtaMin,
    messages,
    awaitingReply: awaitingStaffReply(messages),
    canMessage: patient.status !== "left",
  };
}

function buildTimeline(status: PatientStatus) {
  if (status === "left") {
    return [
      { status: "checked_in", label: "Checked in", state: "done" as const },
      { status: "left", label: "Left", state: "current" as const },
    ];
  }

  if (status === "escalated") {
    return [
      { status: "checked_in", label: "Checked in", state: "done" as const },
      { status: "triaging", label: "Reviewing", state: "done" as const },
      {
        status: "escalated",
        label: "Needs a prompt look",
        state: "current" as const,
      },
      { status: "called", label: "Called", state: "upcoming" as const },
      {
        status: "in_progress",
        label: "With a clinician",
        state: "upcoming" as const,
      },
      { status: "completed", label: "Visit finished", state: "upcoming" as const },
    ];
  }

  const currentIndex = TIMELINE.findIndex((step) => step.status === status);
  return TIMELINE.map((step, index) => ({
    status: step.status,
    label: step.label,
    state:
      currentIndex === -1
        ? ("upcoming" as const)
        : index < currentIndex
          ? ("done" as const)
          : index === currentIndex
            ? ("current" as const)
            : ("upcoming" as const),
  }));
}

export async function liveWaitEstimate() {
  const queue = await prisma.patient.findMany({
    where: { status: { in: QUEUE_STATUSES } },
    select: { locationId: true, waitEstimateMin: true },
  });
  const estimates = queue
    .map((row) => row.waitEstimateMin)
    .filter((value): value is number => value != null);
  const waitEstimateMin =
    estimates.length > 0 ? Math.min(...estimates) : queue.length === 0 ? 0 : null;
  // Prefer the flow optimizer's prediction for someone walking in now.
  const plan = await computeFlowPlan().catch(() => null);
  const locations = summarizeLocationQueues(queue).map((row) => {
    const predicted = plan?.clinics.find((clinic) => clinic.locationId === row.locationId)?.newArrivalWaitMin;
    return { ...row, walkInWaitMin: predicted ?? null, ...(predicted == null ? {} : { waitMin: predicted, waitMax: predicted }) };
  });
  return {
    queueCount: queue.length,
    generatedAt: plan?.generatedAt ?? new Date().toISOString(),
    waitEstimateMin: locations.some((row) => row.waitMin != null) ? Math.min(...locations.flatMap((row) => (row.waitMin == null ? [] : [row.waitMin]))) : waitEstimateMin,
    locations,
  };
}
