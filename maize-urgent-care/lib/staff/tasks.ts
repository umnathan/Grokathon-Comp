import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import {
  ApiError,
  rejectIfBearer,
  replayStaffHeader,
  runStaffMutation,
  staffIdempotencyKey,
} from "@/lib/staff/http";
import { recordEvent } from "@/lib/staff/recordEvent";
import { approveTask as approveAnyTask, rejectTask as rejectAnyTask, StaffError } from "@/lib/staffOps";

/** Task types decided by `decide` below. Every other type (room moves, no-shows,
 * reschedule offers, care messages, cancellations) goes through lib/staffOps. */
const DECIDED_HERE = new Set(["publish_avs", "book_followup", "reassign_provider", "escalate_beyond_notify"]);

async function delegated(
  taskId: string,
  body: Record<string, unknown>,
  status: "approved" | "rejected",
): Promise<{ replayed: boolean; result: Omit<TaskDecision, "replayed"> } | null> {
  const task = await prisma.task.findUnique({ where: { id: taskId }, select: { type: true } });
  if (!task || DECIDED_HERE.has(task.type)) return null;
  const note = typeof body.note === "string" ? body.note.trim() : "";
  const decidedBy = typeof body.decidedBy === "string" && body.decidedBy.trim() ? body.decidedBy.trim() : undefined;
  try {
    const outcome = status === "approved"
      ? await approveAnyTask(taskId, note, decidedBy)
      : await rejectAnyTask(taskId, note, decidedBy);
    const { replayed, ...result } = outcome;
    return { replayed, result: { task_id: result.task_id, status: result.status, applied: result.applied ?? null } };
  } catch (error) {
    if (error instanceof StaffError) {
      const code = typeof error.body.error === "string" ? error.body.error : "task_failed";
      throw new ApiError(error.status, code, error.message);
    }
    throw error;
  }
}

export type TaskDecision = {
  task_id: string;
  status: "approved" | "rejected";
  applied: string | null;
  replayed?: boolean;
};

export async function approveTask(options: {
  req: Request;
  taskId: string;
  body: Record<string, unknown>;
}) {
  rejectIfBearer(options.req);
  const replay = await replayStaffHeader<Omit<TaskDecision, "replayed">>(options.req, options.body);
  if (replay) return replay;
  const other = await delegated(options.taskId, options.body, "approved");
  if (other) return other;

  const key = staffIdempotencyKey(options.req, options.body, `task.approved:${options.taskId}`);
  return runStaffMutation(key, () => decide(options.taskId, options.body, "approved", key));
}

export async function rejectTask(options: {
  req: Request;
  taskId: string;
  body: Record<string, unknown>;
}) {
  rejectIfBearer(options.req);
  const replay = await replayStaffHeader<Omit<TaskDecision, "replayed">>(options.req, options.body);
  if (replay) return replay;
  const other = await delegated(options.taskId, options.body, "rejected");
  if (other) return other;

  const key = staffIdempotencyKey(options.req, options.body, `task.rejected:${options.taskId}`);
  return runStaffMutation(key, () => decide(options.taskId, options.body, "rejected", key));
}

async function decide(
  taskId: string,
  body: Record<string, unknown>,
  status: "approved" | "rejected",
  key: string,
): Promise<Omit<TaskDecision, "replayed">> {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { patient: { include: { visit: true } } },
  });
  if (!task) throw new ApiError(404, "not_found", `Task ${taskId} was not found.`);
  if (task.status !== "pending") {
    throw new ApiError(409, "illegal_transition", `Task is already ${task.status}.`);
  }
  const supported =
    task.type === "publish_avs" ||
    task.type === "book_followup" ||
    task.type === "reassign_provider" ||
    task.type === "escalate_beyond_notify";
  if (!supported) {
    throw new ApiError(409, "task_not_ready", "This task type is not decided on this screen.");
  }

  const decidedBy =
    typeof body.decidedBy === "string" && body.decidedBy.trim()
      ? body.decidedBy.trim()
      : "Front desk (synthetic)";
  const decisionNote = typeof body.note === "string" ? body.note.trim() : null;
  const decidedAt = new Date();

  if (status === "rejected") {
    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: task.id },
        data: { status: "rejected", decidedBy, decisionNote, decidedAt },
      });
      await recordEvent(tx, {
        type: "task.rejected",
        actor: "staff",
        patientId: task.patientId,
        taskId: task.id,
        idempotencyKey: key,
        payload: { task_type: task.type },
      });
    });
    return { task_id: task.id, status, applied: null };
  }

  if (task.type === "publish_avs") {
    const draft = task.patient?.visit?.avsDraft?.trim();
    if (!draft || !task.patient?.visit) {
      throw new ApiError(409, "avs_missing", "There is no after-visit draft to publish.");
    }
    const statusPageText = `Your visit summary is ready. ${DISCLAIMER}`;
    await prisma.$transaction(async (tx) => {
      await tx.visit.update({
        where: { id: task.patient!.visit!.id },
        data: { avsFinal: draft, avsApprovedAt: decidedAt, avsApprovedBy: decidedBy },
      });
      await tx.task.update({
        where: { id: task.id },
        data: { status: "approved", decidedBy, decisionNote, decidedAt },
      });
      if (task.patientId) {
        await tx.patient.update({
          where: { id: task.patientId },
          data: { statusPageText },
        });
      }
      await recordEvent(tx, {
        type: "avs.approved",
        actor: "staff",
        patientId: task.patientId,
        taskId: task.id,
        idempotencyKey: `${key}:avs`,
        payload: { avs_final: draft },
      });
      await recordEvent(tx, {
        type: "task.approved",
        actor: "staff",
        patientId: task.patientId,
        taskId: task.id,
        idempotencyKey: key,
        payload: { task_type: task.type },
      });
      await recordEvent(tx, {
        type: "patient.status_page_updated",
        actor: "staff",
        patientId: task.patientId,
        idempotencyKey: `patient.status_page_updated:avs:${task.patientId}`,
        payload: { status_page_text: statusPageText },
      });
    });
    return { task_id: task.id, status, applied: "avs_final_published" };
  }

  if (task.type === "reassign_provider") {
    const payload = asRecord(task.payload);
    const selectedProvider = payload.provider_id ?? payload.to_provider_id;
    const providerId = typeof selectedProvider === "string" ? selectedProvider : null;
    if (!task.patientId || !providerId) {
      throw new ApiError(409, "reassign_missing", "This reassignment does not name a provider.");
    }
    await prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findUnique({ where: { id: task.patientId! }, select: { locationId: true, careFocus: true } });
      const provider = await tx.provider.findUnique({ where: { id: providerId } });
      if (!patient || provider?.locationId !== patient.locationId || provider.status !== "available" ||
        !provider.careFocuses.includes(patient.careFocus ?? "general")) {
        throw new ApiError(409, "provider_unavailable", "That doctor is unavailable or does not match this visit’s clinic and demo care focus.");
      }
      const assigned = await tx.patient.updateMany({
        where: { id: task.patientId!, locationId: patient.locationId, careFocus: patient.careFocus },
        data: { providerId },
      });
      if (assigned.count !== 1) throw new ApiError(409, "visit_changed", "The visit changed. Refresh before reassigning.");
      await tx.task.update({
        where: { id: task.id },
        data: { status: "approved", decidedBy, decisionNote, decidedAt },
      });
      await recordEvent(tx, {
        type: "task.approved",
        actor: "staff",
        patientId: task.patientId,
        taskId: task.id,
        providerId,
        idempotencyKey: key,
        payload: { task_type: task.type },
      });
    });
    return { task_id: task.id, status, applied: "provider_reassigned" };
  }

  if (task.type === "escalate_beyond_notify") {
    await prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id: task.id },
        data: { status: "approved", decidedBy, decisionNote, decidedAt },
      });
      await recordEvent(tx, {
        type: "task.approved",
        actor: "staff",
        patientId: task.patientId,
        taskId: task.id,
        idempotencyKey: key,
        payload: { task_type: task.type },
      });
    });
    return { task_id: task.id, status, applied: "care_change_allowed" };
  }

  const visit = task.patient?.visit;
  const payload = asRecord(task.payload);
  const suggested =
    typeof payload.suggested_at === "string"
      ? new Date(payload.suggested_at)
      : visit?.followUpSuggestedAt ?? null;
  if (!visit || !suggested || Number.isNaN(suggested.getTime())) {
    throw new ApiError(409, "followup_missing", "There is no follow-up time to book.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.visit.update({
      where: { id: visit.id },
      data: { followUpBookedAt: suggested },
    });
    await tx.task.update({
      where: { id: task.id },
      data: { status: "approved", decidedBy, decisionNote, decidedAt },
    });
    await recordEvent(tx, {
      type: "followup.booked",
      actor: "staff",
      patientId: task.patientId,
      taskId: task.id,
      idempotencyKey: `${key}:booked`,
      payload: { follow_up_booked_at: suggested.toISOString() },
    });
    await recordEvent(tx, {
      type: "task.approved",
      actor: "staff",
      patientId: task.patientId,
      taskId: task.id,
      idempotencyKey: key,
      payload: { task_type: task.type },
    });
  });
  return { task_id: task.id, status, applied: "follow_up_booked" };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}
