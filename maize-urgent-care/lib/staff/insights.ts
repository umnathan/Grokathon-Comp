import { prisma } from "@/lib/db";
import { computeFlowPlan } from "@/lib/flow";
import type { LocationId } from "@/lib/locations";

/**
 * Minutes of front-desk work each automated action replaces. These are
 * planning assumptions shown on the Insights page, not measurements.
 */
export const MINUTES_SAVED: Record<string, number> = {
  "triage.written": 4,
  "patient.status_page_updated": 1,
  "avs.drafted": 6,
  "followup.suggested": 2,
  "followup.sent": 2,
  "task.created": 2,
  "room.cleaning": 1,
  "room.available": 1,
};

const AUTOMATED = new Set(["grok_comp_bot_1", "grok_comp_bot_2", "system"]);

function minutesBetween(a: Date, b: Date) {
  return (b.getTime() - a.getTime()) / 60000;
}

function mean(values: number[]) {
  return values.length ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10 : null;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(value * 10) / 10;
}

/** Clinic performance over the last 24 hours, optionally for one clinic. */
export async function loadInsights(locationId?: string) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const patients = await prisma.patient.findMany({
    where: { arrivedAt: { gte: since }, ...(locationId ? { locationId } : {}) },
    include: {
      events: { select: { type: true, actor: true, occurredAt: true, payload: true } },
      redFlagAcks: { select: { createdAt: true, acknowledgedAt: true } },
      messages: { where: { status: "sent" }, select: { direction: true, sender: true, createdAt: true }, orderBy: { createdAt: "asc" } },
      tasks: { select: { status: true, type: true } },
    },
  });

  const doorToRoom: number[] = [];
  const lengthOfStay: number[] = [];
  const ackMinutes: number[] = [];
  const replyMinutes: number[] = [];
  const feedback: { overall: number; wait: number; communication: number }[] = [];
  const esiMix = [1, 2, 3, 4, 5].map((level) => ({ level, count: 0 }));
  const source = { bot: 0, fallback: 0, staff: 0 };
  const left: Record<string, number> = {};
  const hours = new Map<number, number>();
  let overridden = 0;
  let triaged = 0;
  let automatedActions = 0;
  let humanActions = 0;
  let minutesSaved = 0;
  let autoReplies = 0;
  let patientMessages = 0;

  for (const patient of patients) {
    const called = patient.events.find((e) => e.type === "patient.called");
    if (called) doorToRoom.push(minutesBetween(patient.arrivedAt, called.occurredAt));
    const completed = patient.events.find((e) => e.type === "visit.completed");
    if (completed) lengthOfStay.push(minutesBetween(patient.arrivedAt, completed.occurredAt));
    if (patient.esiLevel) esiMix[patient.esiLevel - 1].count += 1;
    if (patient.esiSource) source[patient.esiSource] += 1;
    if (patient.events.some((e) => e.type === "triage.written")) triaged += 1;
    if (patient.events.some((e) => e.type === "esi.overridden")) overridden += 1;
    if (patient.status === "left") left[patient.leftReason ?? "other"] = (left[patient.leftReason ?? "other"] ?? 0) + 1;
    const hour = new Date(patient.arrivedAt).getTime();
    const bucket = Math.floor(hour / 3_600_000);
    hours.set(bucket, (hours.get(bucket) ?? 0) + 1);

    for (const ack of patient.redFlagAcks) {
      if (ack.acknowledgedAt) ackMinutes.push(minutesBetween(ack.createdAt, ack.acknowledgedAt));
    }
    for (const event of patient.events) {
      if (AUTOMATED.has(event.actor)) {
        automatedActions += 1;
        minutesSaved += MINUTES_SAVED[event.type] ?? 0;
      } else if (event.actor === "staff") {
        humanActions += 1;
      }
      if (event.type === "patient.feedback" && event.payload && typeof event.payload === "object") {
        const p = event.payload as Record<string, unknown>;
        if (typeof p.overall === "number" && typeof p.wait === "number" && typeof p.communication === "number") {
          feedback.push({ overall: p.overall, wait: p.wait, communication: p.communication });
        }
      }
    }
    let lastQuestion: Date | null = null;
    for (const message of patient.messages) {
      if (message.direction === "inbound") {
        patientMessages += 1;
        lastQuestion ??= message.createdAt;
      } else if (message.sender === "grok") {
        autoReplies += 1;
        minutesSaved += 1;
      } else if (message.sender === "staff" && lastQuestion) {
        replyMinutes.push(minutesBetween(lastQuestion, message.createdAt));
        lastQuestion = null;
      }
    }
  }

  const tasks = patients.flatMap((p) => p.tasks);
  const decided = tasks.filter((t) => t.status === "approved" || t.status === "rejected");
  const nowBucket = Math.floor(Date.now() / 3_600_000);
  const arrivalsByHour = Array.from({ length: 12 }, (_, i) => {
    const bucket = nowBucket - 11 + i;
    return { hourStart: new Date(bucket * 3_600_000).toISOString(), count: hours.get(bucket) ?? 0 };
  });

  const plan = await computeFlowPlan(locationId as LocationId | undefined).catch(() => null);
  const active = (plan?.clinics ?? []).filter((clinic) => clinic.order.length > 0);
  const flow = {
    waiting: active.reduce((sum, clinic) => sum + clinic.order.length, 0),
    plansEvaluated: active.reduce((sum, clinic) => sum + clinic.search.plansEvaluated, 0),
    optimizedAvgWaitMin: active.length ? Math.round(active.reduce((sum, c) => sum + (c.predicted.avgWaitMin ?? 0) * c.order.length, 0) / Math.max(1, active.reduce((s2, c) => s2 + c.order.length, 0))) : null,
    firstComeAvgWaitMin: active.length ? Math.round(active.reduce((sum, c) => sum + (c.predicted.firstComeAvgWaitMin ?? 0) * c.order.length, 0) / Math.max(1, active.reduce((s2, c) => s2 + c.order.length, 0))) : null,
    bestClinicSavedPct: active.length ? Math.max(...active.map((c) => c.predicted.weightedSavedPct ?? 0)) : null,
  };

  return {
    flow,
    generatedAt: new Date().toISOString(),
    windowHours: 24,
    patients: {
      checkedIn: patients.length,
      inClinic: patients.filter((p) => ["checked_in", "triaging", "waiting", "escalated", "called", "in_progress"].includes(p.status)).length,
      completed: patients.filter((p) => p.status === "completed").length,
      left,
    },
    times: {
      medianDoorToRoomMin: median(doorToRoom),
      medianLengthOfStayMin: median(lengthOfStay),
      medianRedFlagAckMin: median(ackMinutes),
      medianStaffReplyMin: median(replyMinutes),
    },
    triage: {
      triaged,
      overridden,
      agreementRate: triaged ? Math.round(((triaged - overridden) / triaged) * 100) : null,
      source,
      esiMix,
    },
    approvals: {
      pending: tasks.filter((t) => t.status === "pending").length,
      approved: tasks.filter((t) => t.status === "approved").length,
      rejected: tasks.filter((t) => t.status === "rejected").length,
      approvalRate: decided.length ? Math.round((tasks.filter((t) => t.status === "approved").length / decided.length) * 100) : null,
    },
    feedback: {
      responses: feedback.length,
      overall: mean(feedback.map((f) => f.overall)),
      wait: mean(feedback.map((f) => f.wait)),
      communication: mean(feedback.map((f) => f.communication)),
    },
    messages: { fromPatients: patientMessages, autoReplies },
    automation: {
      automatedActions,
      humanActions,
      share: automatedActions + humanActions ? Math.round((automatedActions / (automatedActions + humanActions)) * 100) : null,
      minutesSaved,
      assumptions: MINUTES_SAVED,
    },
    arrivalsByHour,
  };
}

export type Insights = Awaited<ReturnType<typeof loadInsights>>;
