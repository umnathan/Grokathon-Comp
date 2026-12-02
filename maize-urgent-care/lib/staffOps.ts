import { Actor, LeftReason, Prisma, TaskType } from "@prisma/client";

import { DISCLAIMER, esiLabel } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { runDischargeFallback } from "@/lib/discharge";
import { withIdempotency } from "@/lib/idempotency";
import { DEFAULT_LOCATION, type LocationId } from "@/lib/locations";
import { eventLocation } from "@/lib/staff/location";
import { postGrokWebhook } from "@/lib/webhooks";

export class StaffError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.message === "string" ? body.message : "Staff action failed");
    this.status = status;
    this.body = body;
  }
}

const LEFT_FROM = new Set(["checked_in", "triaging", "waiting", "called", "escalated", "in_progress"]);
const LEFT_REASONS = new Set<LeftReason>(["walked_out", "no_show", "cancelled", "other"]);

type Tx = Prisma.TransactionClient;

async function writeEvent(
  tx: Tx,
  input: {
    type: string;
    actor: Actor;
    idempotencyKey: string;
    payload: Prisma.InputJsonValue;
    patientId?: string | null;
    roomId?: string | null;
    providerId?: string | null;
    taskId?: string | null;
  },
) {
  await tx.event.create({
    data: {
      type: input.type,
      actor: input.actor,
      idempotencyKey: input.idempotencyKey,
      payload: input.payload,
      patientId: input.patientId ?? null,
      roomId: input.roomId ?? null,
      providerId: input.providerId ?? null,
      taskId: input.taskId ?? null,
    },
  });
}

function groupOf(patient: { escalate: boolean; escalateAcknowledgedAt: Date | null; redFlagAcks: { acknowledgedAt: Date | null }[] }) {
  const unacked = patient.redFlagAcks.some((flag) => !flag.acknowledgedAt) || (patient.escalate && !patient.escalateAcknowledgedAt && patient.redFlagAcks.length === 0);
  if (patient.redFlagAcks.some((flag) => !flag.acknowledgedAt)) return 0;
  if (patient.redFlagAcks.length > 0 || patient.escalate) return 1;
  return unacked ? 0 : 2;
}

export async function getBoard() {
  const [patients, rooms, providers, tasks] = await Promise.all([
    prisma.patient.findMany({
      where: { status: { notIn: ["completed", "left"] } },
      include: { redFlagAcks: true, room: true, provider: true, visit: true },
    }),
    prisma.room.findMany({ orderBy: { name: "asc" } }),
    prisma.provider.findMany({ orderBy: { name: "asc" } }),
    prisma.task.findMany({ where: { status: "pending" }, orderBy: { createdAt: "desc" }, include: { patient: true } }),
  ]);
  patients.sort((a, b) => {
    const group = groupOf(a) - groupOf(b);
    if (group !== 0) return group;
    const esi = (a.esiLevel ?? 99) - (b.esiLevel ?? 99);
    if (esi !== 0) return esi;
    return a.arrivedAt.getTime() - b.arrivedAt.getTime();
  });
  return {
    patients: patients.map((patient) => ({
      id: patient.id,
      visitId: patient.visit?.id ?? null,
      name: patient.name,
      status: patient.status,
      esiLevel: patient.esiLevel,
      esiLabel: patient.esiLabel,
      esiSource: patient.esiSource,
      waitEstimateMin: patient.waitEstimateMin,
      roomId: patient.roomId,
      roomName: patient.room?.name ?? null,
      providerId: patient.providerId,
      providerName: patient.provider?.name ?? null,
      arrivedAt: patient.arrivedAt,
      symptoms: patient.symptoms,
      unacknowledgedFlags: patient.redFlagAcks.filter((flag) => !flag.acknowledgedAt).map((flag) => flag.flag),
    })),
    rooms,
    providers,
    tasks: tasks.map((task) => ({
      id: task.id,
      type: task.type,
      title: task.title,
      rationale: task.rationale,
      recommendedAction: task.recommendedAction,
      expectedBenefit: task.expectedBenefit,
      requiresApproval: task.requiresApproval,
      patientId: task.patientId,
      patientName: task.patient?.name ?? null,
    })),
  };
}

export async function callNext(locationId: LocationId = DEFAULT_LOCATION) {
  return prisma.$transaction(async (tx) => {
    const ranked = await tx.patient.findMany({
      where: { locationId, status: { in: ["waiting", "escalated"] } },
      include: { redFlagAcks: true },
      orderBy: [{ arrivedAt: "asc" }],
    });
    ranked.sort((a, b) => {
      const esi = (a.esiLevel ?? 99) - (b.esiLevel ?? 99);
      if (esi !== 0) return esi;
      return a.arrivedAt.getTime() - b.arrivedAt.getTime();
    });
    if (ranked.length === 0) {
      throw new StaffError(409, { error: "nobody_waiting", message: "No patient is waiting. Call next was not applied." });
    }
    const index = ranked.findIndex((patient) => !patient.redFlagAcks.some((flag) => !flag.acknowledgedAt));
    if (index === -1) {
      throw new StaffError(409, {
        error: "red_flags_unacknowledged",
        message: "An unacknowledged red-flag patient ranks above the patient who would be called next. Staff cannot skip past them. Call next was not applied.",
        blockingPatientIds: ranked.map((patient) => patient.id),
      });
    }
    const blockers = ranked.slice(0, index).filter((patient) => patient.redFlagAcks.some((flag) => !flag.acknowledgedAt));
    if (blockers.length > 0) {
      throw new StaffError(409, {
        error: "red_flags_unacknowledged",
        message: "An unacknowledged red-flag patient ranks above the patient who would be called next. Staff cannot skip past them. Call next was not applied.",
        blockingPatientIds: blockers.map((patient) => patient.id),
      });
    }
    const rooms = await tx.room.findMany({ where: { locationId, status: "available" }, orderBy: { name: "asc" } });
    if (rooms.length === 0) {
      throw new StaffError(409, { error: "no_room_available", message: "No room is available. Call next was not applied." });
    }
    const patient = ranked[index];
    let provider = patient.providerId ? await tx.provider.findUnique({ where: { id: patient.providerId } }) : null;
    const keepAssigned = provider?.locationId === locationId && (provider.status === "available" || provider.status === "late");
    if (!keepAssigned) {
      provider = await tx.provider.findFirst({ where: { locationId, status: "available" }, orderBy: { name: "asc" } });
    }
    if (!provider) {
      throw new StaffError(409, { error: "no_provider_available", message: "No provider is available. Call next was not applied." });
    }
    const room = rooms[0];
    const text = `Go to ${room.name}. ${DISCLAIMER}`;
    await tx.patient.update({
      where: { id: patient.id },
      data: { status: "called", roomId: room.id, providerId: provider.id, statusPageText: text },
    });
    await tx.room.update({ where: { id: room.id }, data: { status: "occupied" } });
    if (provider.status === "available") {
      await tx.provider.update({ where: { id: provider.id }, data: { status: "with_patient" } });
    }
    await writeEvent(tx, {
      type: "patient.called",
      actor: "staff",
      patientId: patient.id,
      roomId: room.id,
      providerId: provider.id,
      idempotencyKey: `patient.called:${patient.id}`,
      payload: { room_id: room.id, room_name: room.name, provider_id: provider.id },
    });
    await writeEvent(tx, {
      type: "room.occupied",
      actor: "staff",
      patientId: patient.id,
      roomId: room.id,
      idempotencyKey: `room.occupied:${room.id}:${patient.id}`,
      payload: { patient_id: patient.id },
    });
    await writeEvent(tx, {
      type: "patient.status_page_updated",
      actor: "staff",
      patientId: patient.id,
      idempotencyKey: `patient.called:${patient.id}:status`,
      payload: { status_page_text: text },
    });
    return {
      patientId: patient.id,
      patientName: patient.name,
      status: "called" as const,
      roomId: room.id,
      roomName: room.name,
      providerId: provider.id,
      providerName: provider.name,
    };
  });
}

export async function acknowledgeFlag(patientId: string, flag: string, acknowledgedBy: string) {
  const key = `redflag.acknowledged:${patientId}:${flag}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const row = await prisma.redFlagAcknowledgement.findUnique({ where: { patientId_flag: { patientId, flag } } });
    if (!row) throw new StaffError(404, { error: "not_found", message: "That red flag is not on this patient." });
    if (row.acknowledgedAt) return { patientId, flag, replayed: true };
    const when = new Date();
    await prisma.redFlagAcknowledgement.update({
      where: { id: row.id },
      data: { acknowledgedAt: when, acknowledgedBy },
    });
    const remaining = await prisma.redFlagAcknowledgement.count({ where: { patientId, acknowledgedAt: null } });
    if (remaining === 0) {
      await prisma.patient.update({
        where: { id: patientId },
        data: { escalateAcknowledgedAt: when, escalateAcknowledgedBy: acknowledgedBy },
      });
    }
    await prisma.event.create({
      data: {
        type: "redflag.acknowledged",
        actor: "staff",
        patientId,
        idempotencyKey: key,
        payload: { flag, acknowledged_by: acknowledgedBy, acknowledged_at: when.toISOString() },
      },
    });
    return { patientId, flag, acknowledgedBy, replayed: false };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function overrideEsi(patientId: string, level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 5) {
    throw new StaffError(400, { error: "bad_esi", message: "esiLevel must be an integer from 1 to 5." });
  }
  const key = `esi.overridden:${patientId}:${level}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (!patient) throw new StaffError(404, { error: "not_found", message: "Patient not found." });
    if (patient.status === "completed" || patient.status === "left") {
      throw new StaffError(409, { error: "illegal_transition", message: "Queue priority cannot change after the visit is closed." });
    }
    const label = esiLabel(level as 1 | 2 | 3 | 4 | 5);
    const text = `${label}. A staff member updated the queue priority. ${DISCLAIMER}`;
    await prisma.patient.update({
      where: { id: patientId },
      data: { esiLevel: level, esiLabel: label, esiSource: "staff", statusPageText: text },
    });
    await prisma.event.create({
      data: {
        type: "esi.overridden",
        actor: "staff",
        patientId,
        idempotencyKey: key,
        payload: { original: patient.esiLevelOriginal, new: level },
      },
    });
    return { patientId, esiLevel: level, esiLabel: label };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function startVisit(patientId: string) {
  const key = `visit.started:${patientId}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, include: { room: true } });
    if (!patient) throw new StaffError(404, { error: "not_found", message: "Patient not found." });
    if (patient.status !== "called") {
      throw new StaffError(409, { error: "illegal_transition", message: `Cannot start a visit from ${patient.status}.` });
    }
    await prisma.patient.update({ where: { id: patientId }, data: { status: "in_progress" } });
    await prisma.event.create({
      data: {
        type: "visit.started",
        actor: "staff",
        patientId,
        roomId: patient.roomId,
        idempotencyKey: key,
        payload: { room_name: patient.room?.name ?? null },
      },
    });
    return { patientId, status: "in_progress" as const };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function completeVisit(patientId: string) {
  const key = `visit.completed:${patientId}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: { visit: true, provider: true, room: true },
    });
    if (!patient?.visit) throw new StaffError(404, { error: "not_found", message: "Visit not found." });
    if (patient.status !== "in_progress") {
      throw new StaffError(409, { error: "illegal_transition", message: `Cannot complete a visit from ${patient.status}.` });
    }
    await prisma.patient.update({ where: { id: patientId }, data: { status: "completed" } });
    await prisma.visit.update({ where: { id: patient.visit.id }, data: { completedAt: new Date() } });
    if (patient.provider?.status === "with_patient") {
      await prisma.provider.update({ where: { id: patient.provider.id }, data: { status: "available" } });
      await prisma.event.create({
        data: {
          type: "provider.available",
          actor: "system",
          patientId,
          providerId: patient.provider.id,
          idempotencyKey: `${key}:provider.available`,
          payload: { from_status: "with_patient" },
        },
      });
    }
    await prisma.event.create({
      data: {
        type: "visit.completed",
        actor: "staff",
        patientId,
        roomId: patient.roomId,
        providerId: patient.providerId,
        idempotencyKey: key,
        payload: { room_id: patient.roomId },
      },
    });
    return {
      patientId,
      status: "completed" as const,
      roomId: patient.roomId,
      callbackUrl: `${(process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "")}/api/patients/${patientId}/discharge`,
    };
  });
  if (!wrapped.replayed) {
    const base = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: { room: true, provider: true },
    });
    let delivered = false;
    try {
      const posted = await postGrokWebhook({
        env: "GROKBOT_DISCHARGE_WEBHOOK_URL",
        idempotencyKey: key,
        body: {
          event: "visit.completed",
          idempotency_key: key,
          occurred_at: new Date().toISOString(),
          callback_url: `${base}/api/patients/${patientId}/discharge`,
          patient: {
            id: patient?.id,
            name: patient?.name,
            age: patient?.age,
            status: "completed",
            esi_level: patient?.esiLevel,
            esi_level_original: patient?.esiLevelOriginal,
            symptoms: patient?.symptoms,
            body_area: patient?.bodyArea,
            triage_reason: patient?.triageReason,
            room: patient?.room ? { id: patient.room.id, name: patient.room.name, status: patient.room.status } : null,
            provider: patient?.provider
              ? { id: patient.provider.id, name: patient.provider.name, status: patient.provider.status }
              : null,
          },
        },
      });
      delivered = posted.delivered && posted.status >= 200 && posted.status < 300;
    } catch {
      delivered = false;
    }
    if (!delivered) {
      try {
        await runDischargeFallback({ patientId, idempotencyKey: `discharge:${patientId}` });
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("not implemented")) throw error;
      }
    }
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

async function freeRoomAndProvider(patientId: string, key: string) {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    include: { room: true, provider: true },
  });
  if (!patient) return;
  if (patient.room?.status === "occupied") {
    await prisma.room.update({ where: { id: patient.room.id }, data: { status: "cleaning" } });
    await prisma.event.create({
      data: {
        type: "room.cleaning",
        actor: "staff",
        patientId,
        roomId: patient.room.id,
        idempotencyKey: `${key}:room.cleaning`,
        payload: { patient_id: patientId },
      },
    });
    await prisma.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
    await prisma.event.create({
      data: {
        type: "room.available",
        actor: "staff",
        patientId,
        roomId: patient.room.id,
        idempotencyKey: `${key}:room.available`,
        payload: { from_status: "cleaning" },
      },
    });
  }
  if (patient.provider?.status === "with_patient") {
    await prisma.provider.update({ where: { id: patient.provider.id }, data: { status: "available" } });
    await prisma.event.create({
      data: {
        type: "provider.available",
        actor: "system",
        patientId,
        providerId: patient.provider.id,
        idempotencyKey: `${key}:provider.available`,
        payload: { from_status: "with_patient" },
      },
    });
  }
  await prisma.patient.update({ where: { id: patientId }, data: { roomId: null } });
}

export async function markLeft(patientId: string, leftReason: string) {
  if (!LEFT_REASONS.has(leftReason as LeftReason)) {
    throw new StaffError(400, { error: "bad_left_reason", message: "leftReason is not a known value." });
  }
  const key = `patient.left:${patientId}:${leftReason}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (!patient) throw new StaffError(404, { error: "not_found", message: "Patient not found." });
    if (!LEFT_FROM.has(patient.status)) {
      throw new StaffError(409, { error: "illegal_transition", message: `Cannot mark left from ${patient.status}.` });
    }
    await prisma.patient.update({
      where: { id: patientId },
      data: {
        status: "left",
        leftReason: leftReason as LeftReason,
        statusPageText: `You have left the queue. ${DISCLAIMER}`,
      },
    });
    await prisma.event.create({
      data: {
        type: "patient.left",
        actor: "staff",
        patientId,
        roomId: patient.roomId,
        idempotencyKey: key,
        payload: { left_reason: leftReason },
      },
    });
    await freeRoomAndProvider(patientId, key);
    return { patientId, status: "left" as const, leftReason };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function setRoomStatus(roomId: string, status: "available" | "down", downReason?: string) {
  const room = await prisma.room.findUnique({ where: { id: roomId } });
  if (!room) throw new StaffError(404, { error: "not_found", message: "Room not found." });
  if (status === "down") {
    if (room.status === "down") {
      throw new StaffError(409, { error: "illegal_transition", message: `${room.name} is already down.` });
    }
    const key = `room.down:${roomId}:${Date.now()}`;
    await prisma.room.update({
      where: { id: roomId },
      data: { status: "down", downReason: downReason || "Marked down by staff (synthetic demo)" },
    });
    await prisma.event.create({
      data: {
        type: "room.down",
        actor: "staff",
        roomId,
        idempotencyKey: key,
        payload: {
          reason: downReason || "Marked down by staff (synthetic demo)",
          issue: `${room.name} is down`,
          why_it_matters: `${room.name} cannot take the next patient until it is available again.`,
          recommended_action: "Call the next patient into another available room.",
          expected_benefit: "The queue keeps moving while this room is out.",
        },
      },
    });
    return { roomId, status: "down" as const };
  }
  if (room.status !== "cleaning" && room.status !== "down") {
    throw new StaffError(409, { error: "illegal_transition", message: `${room.name} cannot be marked available from ${room.status}.` });
  }
  const key = `room.available:${roomId}:${room.status}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    await prisma.room.update({ where: { id: roomId }, data: { status: "available", downReason: null } });
    await prisma.event.create({
      data: {
        type: "room.available",
        actor: "staff",
        roomId,
        idempotencyKey: key,
        payload: { from_status: room.status },
      },
    });
    return { roomId, status: "available" as const };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function addRoom(name: string) {
  const trimmed = name.trim();
  if (!trimmed) throw new StaffError(400, { error: "bad_name", message: "Room name is required." });
  const existing = await prisma.room.findUnique({ where: { locationId_name: { locationId: DEFAULT_LOCATION, name: trimmed } } });
  if (existing) throw new StaffError(409, { error: "duplicate_room", message: `${trimmed} already exists.` });
  const room = await prisma.room.create({ data: { name: trimmed, status: "available" } });
  return { room };
}

export async function getVisit(visitId: string) {
  const visit = await prisma.visit.findUnique({
    where: { id: visitId },
    include: {
      patient: { include: { room: true, provider: true, redFlagAcks: true, tasks: { orderBy: { createdAt: "desc" } }, events: { orderBy: { occurredAt: "asc" } } } },
    },
  });
  if (!visit) throw new StaffError(404, { error: "not_found", message: "Visit not found." });
  return visit;
}

export async function editDraft(visitId: string, draft: string) {
  const text = draft.trim();
  if (!text) throw new StaffError(400, { error: "empty_draft", message: "The summary draft cannot be empty." });
  const safe = text.includes("This is not a diagnosis.") ? text : `${text} ${DISCLAIMER}`;
  const key = `avs.edited:${visitId}:${safe.length}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const visit = await prisma.visit.findUnique({ where: { id: visitId } });
    if (!visit) throw new StaffError(404, { error: "not_found", message: "Visit not found." });
    if (visit.avsApprovedAt) throw new StaffError(409, { error: "already_published", message: "The summary is already published." });
    await prisma.visit.update({ where: { id: visitId }, data: { avsDraft: safe } });
    await prisma.event.create({
      data: {
        type: "avs.edited",
        actor: "staff",
        patientId: visit.patientId,
        idempotencyKey: `${key}:${Date.now()}`,
        payload: { avs_draft: safe },
      },
    });
    return { visitId, avsDraft: safe };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function approveTask(taskId: string, note: string, decidedBy = "Front desk (synthetic)") {
  const key = `task.approved:${taskId}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new StaffError(404, { error: "not_found", message: "Task not found." });
    if (task.status !== "pending") throw new StaffError(409, { error: "task_closed", message: `This task is already ${task.status}.` });
    const applied = await applyTask(task);
    await prisma.task.update({
      where: { id: taskId },
      data: { status: "approved", decidedBy, decisionNote: note || null, decidedAt: new Date() },
    });
    await prisma.event.create({
      data: {
        type: "task.approved",
        actor: "staff",
        patientId: task.patientId,
        taskId,
        idempotencyKey: key,
        payload: { task_type: task.type },
      },
    });
    return { task_id: taskId, status: "approved" as const, applied, replayed: false };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

async function applyTask(task: { id: string; type: TaskType; patientId: string | null; payload: Prisma.JsonValue }) {
  const payload = task.payload && typeof task.payload === "object" && !Array.isArray(task.payload)
    ? (task.payload as Record<string, unknown>)
    : {};
  const patientId = task.patientId || (typeof payload.patient_id === "string" ? payload.patient_id : "");
  // Moves and queue changes only make sense while the patient is still here.
  const LIVE_ONLY: TaskType[] = ["reassign_room", "reassign_provider", "mark_no_show", "offer_reschedule", "cancel_visit"];
  if (LIVE_ONLY.includes(task.type) && patientId) {
    const current = await prisma.patient.findUnique({ where: { id: patientId }, select: { status: true } });
    if (current && (current.status === "left" || current.status === "completed")) {
      throw new StaffError(409, {
        error: "patient_gone",
        message: `This patient has already ${current.status === "left" ? "left" : "finished their visit"}. Reject this proposal to close it.`,
      });
    }
  }
  if (task.type === "publish_avs") {
    const visit = await prisma.visit.findUnique({ where: { patientId } });
    if (!visit?.avsDraft) throw new StaffError(409, { error: "no_draft", message: "There is no summary draft to publish." });
    await prisma.visit.update({
      where: { id: visit.id },
      data: { avsFinal: visit.avsDraft, avsApprovedAt: new Date(), avsApprovedBy: "Front desk (synthetic)" },
    });
    await prisma.patient.update({
      where: { id: patientId },
      data: { statusPageText: `Your visit summary is ready. ${DISCLAIMER}` },
    });
    await prisma.event.create({
      data: {
        type: "avs.approved",
        actor: "staff",
        patientId,
        taskId: task.id,
        idempotencyKey: `avs.approved:${task.id}`,
        payload: { avs_final: visit.avsDraft },
      },
    });
    return "avs_final_published";
  }
  if (task.type === "book_followup" || task.type === "reschedule_followup") {
    const visit = await prisma.visit.findUnique({ where: { patientId } });
    const suggested = typeof payload.suggested_at === "string" ? payload.suggested_at : visit?.followUpSuggestedAt?.toISOString();
    if (!visit || !suggested) throw new StaffError(409, { error: "no_slot", message: "There is no follow-up time to book." });
    const when = new Date(suggested);
    await prisma.visit.update({ where: { id: visit.id }, data: { followUpBookedAt: when } });
    await prisma.event.create({
      data: {
        type: "followup.booked",
        actor: "staff",
        patientId,
        taskId: task.id,
        idempotencyKey: `followup.booked:${task.id}`,
        payload: { follow_up_booked_at: when.toISOString() },
      },
    });
    return "follow_up_booked";
  }
  if (task.type === "reassign_provider") {
    const toId = typeof payload.to_provider_id === "string" ? payload.to_provider_id : "";
    const provider = toId ? await prisma.provider.findUnique({ where: { id: toId } }) : null;
    if (!provider || provider.status === "off") {
      throw new StaffError(409, { error: "provider_unavailable", message: "That provider is not available." });
    }
    await prisma.patient.update({ where: { id: patientId }, data: { providerId: provider.id } });
    return "provider_reassigned";
  }
  if (task.type === "cancel_visit") {
    await markLeft(patientId, "cancelled");
    return "visit_cancelled";
  }
  if (task.type === "send_care_message") {
    const text = typeof payload.body === "string" ? payload.body : "";
    if (!text) throw new StaffError(409, { error: "no_message", message: "There is no message to send." });
    await prisma.message.create({
      data: {
        patientId,
        direction: "outbound",
        channel: "in_app",
        changesCare: true,
        taskId: task.id,
        status: "sent",
        sentAt: new Date(),
        body: text.includes("This is not a diagnosis.") ? text : `${text} ${DISCLAIMER}`,
      },
    });
    return "care_message_sent";
  }
  if (task.type === "reassign_room") {
    const toId = typeof payload.to_room_id === "string" ? payload.to_room_id : "";
    const room = toId ? await prisma.room.findUnique({ where: { id: toId } }) : null;
    if (!room || room.status !== "available") {
      throw new StaffError(409, { error: "room_unavailable", message: "That room is not available." });
    }
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, include: { room: true } });
    if (patient?.room?.status === "occupied") {
      await prisma.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
    }
    const moving = patient && (patient.status === "called" || patient.status === "in_progress");
    await prisma.patient.update({
      where: { id: patientId },
      data: {
        roomId: room.id,
        statusPageText: moving ? `Go to ${room.name}. ${DISCLAIMER}` : undefined,
      },
    });
    if (moving) {
      await prisma.room.update({ where: { id: room.id }, data: { status: "occupied" } });
    }
    return "room_reassigned";
  }
  if (task.type === "mark_no_show") {
    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: { room: true, provider: true },
    });
    if (!patient || patient.status !== "called") {
      throw new StaffError(409, {
        error: "illegal_transition",
        message: "A no-show can only be approved while the patient is still called.",
      });
    }
    await prisma.patient.update({
      where: { id: patientId },
      data: {
        status: "left",
        leftReason: "no_show",
        roomId: null,
        statusPageText: `We released your spot because you were called and did not arrive. Check in at the front desk if you are still here. ${DISCLAIMER}`,
      },
    });
    if (patient.room?.status === "occupied") {
      await prisma.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
    }
    if (patient.provider?.status === "with_patient") {
      await prisma.provider.update({ where: { id: patient.provider.id }, data: { status: "available" } });
    }
    return "marked_no_show";
  }
  if (task.type === "offer_reschedule") {
    const patient = patientId ? await prisma.patient.findUnique({ where: { id: patientId } }) : null;
    if (!patient) throw new StaffError(404, { error: "not_found", message: "Patient not found." });
    const text = `Hi ${patient.name}, a staff member can help you reschedule this visit. Your status page will update. This is an estimate of timing, not a guarantee.`;
    await prisma.message.create({
      data: {
        patientId,
        direction: "outbound",
        channel: "in_app",
        changesCare: false,
        taskId: task.id,
        status: "sent",
        sentAt: new Date(),
        body: text.includes("This is not a diagnosis.") ? text : `${text} ${DISCLAIMER}`,
      },
    });
    await prisma.patient.update({
      where: { id: patientId },
      data: {
        statusPageText: text.includes("This is not a diagnosis.") ? text : `${text} ${DISCLAIMER}`,
      },
    });
    return "reschedule_offered";
  }
  return "recorded";
}

export async function rejectTask(taskId: string, note: string, decidedBy = "Front desk (synthetic)") {
  const key = `task.rejected:${taskId}`;
  const wrapped = await withIdempotency(key, "staff", async () => {
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new StaffError(404, { error: "not_found", message: "Task not found." });
    if (task.status !== "pending") throw new StaffError(409, { error: "task_closed", message: `This task is already ${task.status}.` });
    await prisma.task.update({
      where: { id: taskId },
      data: { status: "rejected", decidedBy, decisionNote: note || null, decidedAt: new Date() },
    });
    await prisma.event.create({
      data: {
        type: "task.rejected",
        actor: "staff",
        patientId: task.patientId,
        taskId,
        idempotencyKey: key,
        payload: { task_type: task.type },
      },
    });
    return { task_id: taskId, status: "rejected" as const, applied: null };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function listEvents() {
  const events = await prisma.event.findMany({
    orderBy: { occurredAt: "desc" },
    take: 200,
    include: { patient: true },
  });
  const [rooms, providers] = await Promise.all([
    prisma.room.findMany({ where: { id: { in: events.flatMap((event) => event.roomId ? [event.roomId] : []) } }, select: { id: true, locationId: true } }),
    prisma.provider.findMany({ where: { id: { in: events.flatMap((event) => event.providerId ? [event.providerId] : []) } }, select: { id: true, locationId: true } }),
  ]);
  const roomLocations = new Map(rooms.map((room) => [room.id, room.locationId]));
  const providerLocations = new Map(providers.map((provider) => [provider.id, provider.locationId]));
  return events.map((event) => ({
    id: event.id,
    type: event.type,
    actor: event.actor,
    patientId: event.patientId,
    patientName: event.patient?.name ?? null,
    locationId: eventLocation(event.payload, event.patient?.locationId, roomLocations.get(event.roomId ?? ""), providerLocations.get(event.providerId ?? "")),
    occurredAt: event.occurredAt,
    payload: event.payload,
  }));
}

export function rejectIfBot(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    throw new StaffError(403, { error: "bot_forbidden", message: "Bots cannot call this route." });
  }
}
