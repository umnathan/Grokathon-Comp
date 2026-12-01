/**
 * Scenario buttons and the Clinic Pulse callback.
 * When GROKBOT_SCENARIO_WEBHOOK_URL is unset, or the POST is not 2xx,
 * the same fallback writes status text and pending tasks.
 * It never sets a patient to called.
 */

import { Prisma, TaskType } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { withIdempotency } from "@/lib/idempotency";
import type { LocationId } from "@/lib/locations";
import { PROV_SYN_LEE, ROOM_SYN_3 } from "@/lib/seedIds";
import { eventLocation } from "@/lib/staff/location";
import { postGrokWebhook } from "@/lib/webhooks";

export class ScenarioError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(typeof body.message === "string" ? body.message : "Scenario failed");
    this.status = status;
    this.body = body;
  }
}

const TASK_TYPES = new Set<string>([
  "publish_avs",
  "book_followup",
  "reassign_provider",
  "reassign_room",
  "mark_no_show",
  "offer_reschedule",
  "cancel_visit",
  "reschedule_followup",
  "escalate_beyond_notify",
  "send_care_message",
]);

function ensureDisclaimer(text: string) {
  const trimmed = text.trim();
  if (trimmed.includes("If this is an emergency call 911.")) return trimmed;
  return `${trimmed} ${DISCLAIMER}`;
}

async function clinicSnapshot() {
  const [providers, rooms, patients] = await Promise.all([
    prisma.provider.findMany({ orderBy: { name: "asc" } }),
    prisma.room.findMany({ orderBy: { name: "asc" } }),
    prisma.patient.findMany({ include: { room: true, provider: true } }),
  ]);
  return {
    providers: providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      role: provider.role,
      status: provider.status,
      late_minutes: provider.lateMinutes,
      expected_back_at: provider.expectedBackAt?.toISOString() ?? null,
    })),
    rooms: rooms.map((room) => ({
      id: room.id,
      name: room.name,
      status: room.status,
      down_reason: room.downReason,
    })),
    patients,
  };
}

function patientWire(patient: {
  id: string;
  name: string;
  age: number | null;
  status: string;
  leftReason: string | null;
  symptoms: string;
  bodyArea: string | null;
  esiLevel: number | null;
  esiLabel: string | null;
  waitEstimateMin: number | null;
  waitLow: number | null;
  waitHigh: number | null;
  waitConfidence: string | null;
  lastSentWaitMin: number | null;
  statusPageText: string | null;
  roomId: string | null;
  providerId: string | null;
  arrivedAt: Date;
  room?: { name: string } | null;
  provider?: { name: string } | null;
}) {
  return {
    id: patient.id,
    name: patient.name,
    age: patient.age,
    status: patient.status,
    left_reason: patient.leftReason,
    symptoms: patient.symptoms,
    body_area: patient.bodyArea,
    esi_level: patient.esiLevel,
    esi_label: patient.esiLabel,
    wait_estimate_min: patient.waitEstimateMin,
    wait_low: patient.waitLow,
    wait_high: patient.waitHigh,
    wait_confidence: patient.waitConfidence,
    last_sent_wait_min: patient.lastSentWaitMin,
    status_page_text: patient.statusPageText,
    room_id: patient.roomId,
    room_name: patient.room?.name ?? null,
    provider_id: patient.providerId,
    provider_name: patient.provider?.name ?? null,
    arrived_at: patient.arrivedAt.toISOString(),
  };
}

async function publish(event: string, key: string, fields: Record<string, unknown>, affectedIds: string[]) {
  const snap = await clinicSnapshot();
  const affected = snap.patients.filter((patient) => affectedIds.includes(patient.id)).map(patientWire);
  const base = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  let delivered = false;
  try {
    const posted = await postGrokWebhook({
      env: "GROKBOT_SCENARIO_WEBHOOK_URL",
      idempotencyKey: key,
      body: {
        event,
        idempotency_key: key,
        occurred_at: new Date().toISOString(),
        callback_url: `${base}/api/clinic/scenario-result`,
        affected_patient_ids: affectedIds,
        affected_patients: affected,
        providers: snap.providers,
        rooms: snap.rooms,
        ...fields,
      },
    });
    delivered = posted.delivered && posted.status >= 200 && posted.status < 300;
  } catch {
    delivered = false;
  }
  return delivered;
}

const SCENARIO_RESULT_EVENTS = new Set([
  "provider.late",
  "room.down",
  "patient.no_show",
  "patient.no_response",
  "long_wait",
  "estimate_drift",
]);

async function sendOperational(
  patientId: string,
  _name: string,
  body: string,
  updateStatus = true,
) {
  const text = ensureDisclaimer(body);
  await prisma.message.create({
    data: {
      patientId,
      direction: "outbound",
      channel: "in_app",
      changesCare: false,
      status: "sent",
      sentAt: new Date(),
      body: text,
    },
  });
  if (updateStatus) {
    await prisma.patient.update({
      where: { id: patientId },
      data: { statusPageText: text },
    });
  }
}

export async function runProviderLate(providerId = PROV_SYN_LEE, minutes = 30) {
  const key = `provider.late:${providerId}:${minutes}`;
  const wrapped = await withIdempotency(key, "scenario", async () => {
    const provider = await prisma.provider.findUnique({ where: { id: providerId } });
    if (!provider) throw new ScenarioError(404, { error: "not_found", message: "Provider not found." });
    if (provider.status !== "available" && provider.status !== "with_patient") {
      throw new ScenarioError(409, { error: "illegal_transition", message: `${provider.name} cannot be marked late from ${provider.status}.` });
    }
    const affected = await prisma.patient.findMany({
      where: { providerId, locationId: provider.locationId, status: { in: ["waiting", "escalated", "called"] } },
      orderBy: { arrivedAt: "asc" },
    });
    const primary = affected[0];
    const alternate = await prisma.provider.findFirst({
      where: { id: { not: providerId }, locationId: provider.locationId, status: "available",
        careFocuses: { has: primary?.careFocus ?? "general" } },
      orderBy: { name: "asc" },
    });
    const issue = `${provider.name} is ${minutes} minutes late`;
    const why = primary ? `${primary.name} is waiting on that provider.` : `No patient is currently assigned to ${provider.name}.`;
    const action = alternate && primary
      ? `Move ${primary.name} to ${alternate.name}, or keep ${provider.name}.`
      : `No other provider is available. Keep ${provider.name}.`;
    const benefit = alternate
      ? `About ${minutes} minutes less wait if ${alternate.name} is available.`
      : "The board does not show another available provider.";
    const expectedBack = new Date(Date.now() + minutes * 60 * 1000);
    await prisma.provider.update({
      where: { id: providerId },
      data: { status: "late", lateMinutes: minutes, expectedBackAt: expectedBack },
    });
    await prisma.event.create({
      data: {
        type: "provider.late",
        actor: "staff",
        providerId,
        patientId: primary?.id ?? null,
        idempotencyKey: key,
        payload: {
          late_minutes: minutes,
          expected_back_at: expectedBack.toISOString(),
          issue,
          why_it_matters: why,
          recommended_action: action,
          expected_benefit: benefit,
          affected_patient_ids: affected.map((patient) => patient.id),
        },
      },
    });
    return {
      issue,
      why_it_matters: why,
      recommended_action: action,
      expected_benefit: benefit,
      provider: {
        id: provider.id,
        name: provider.name,
        status: "late",
        late_minutes: minutes,
        expected_back_at: expectedBack.toISOString(),
      },
      affectedIds: affected.map((patient) => patient.id),
      alternateId: alternate?.id ?? null,
      alternateName: alternate?.name ?? null,
      primaryId: primary?.id ?? null,
      primaryName: primary?.name ?? null,
    };
  });
  if (!wrapped.replayed) {
    const delivered = await publish("provider.late", key, {
      issue: wrapped.result.issue,
      why_it_matters: wrapped.result.why_it_matters,
      recommended_action: wrapped.result.recommended_action,
      expected_benefit: wrapped.result.expected_benefit,
      provider: wrapped.result.provider,
      room: null,
      patient: null,
    }, wrapped.result.affectedIds);
    if (!delivered) await fillProviderLate(wrapped.result, minutes);
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

async function fillProviderLate(result: {
  affectedIds: string[];
  alternateId: string | null;
  alternateName: string | null;
  primaryId: string | null;
  primaryName: string | null;
  issue: string;
  why_it_matters: string;
  recommended_action: string;
  expected_benefit: string;
}, minutes: number) {
  const key = `scenario-result:provider.late:${PROV_SYN_LEE}:${minutes}`;
  await withIdempotency(key, "scenario-fill", async () => {
    for (const patientId of result.affectedIds) {
      const patient = await prisma.patient.findUnique({ where: { id: patientId } });
      if (!patient) continue;
      const wait = (patient.waitEstimateMin ?? 20) + minutes;
      const low = Math.max(0, wait - 8);
      const high = wait + 12;
      await prisma.patient.update({
        where: { id: patientId },
        data: { waitEstimateMin: wait, waitLow: low, waitHigh: high, waitConfidence: "low", lastSentWaitMin: wait },
      });
      await sendOperational(
        patientId,
        patient.name,
        `Hi ${patient.name}, this is Maize Urgent Care. We're running behind. Your estimated wait is now about ${wait} minutes. This is an estimate, not a guarantee. Your status page will update if that changes.`,
      );
    }
    let taskId: string | null = null;
    if (result.primaryId && result.alternateId && result.primaryName && result.alternateName) {
      const task = await prisma.task.create({
        data: {
          type: "reassign_provider",
          requiresApproval: true,
          title: `Reassign ${result.primaryName}`,
          rationale: result.why_it_matters,
          recommendedAction: result.recommended_action,
          expectedBenefit: result.expected_benefit,
          payload: {
            patient_id: result.primaryId,
            from_provider_id: PROV_SYN_LEE,
            to_provider_id: result.alternateId,
          },
          patientId: result.primaryId,
          createdBy: "system",
        },
      });
      taskId = task.id;
      await prisma.event.create({
        data: {
          type: "task.created",
          actor: "system",
          patientId: result.primaryId,
          taskId: task.id,
          idempotencyKey: `${key}:task`,
          payload: { task_type: "reassign_provider", requires_approval: true },
        },
      });
    }
    return { taskId };
  });
}

export async function runRoomDown(roomId = ROOM_SYN_3, reason = "Exam light failed (synthetic demo)") {
  const key = `room.down:${roomId}`;
  const wrapped = await withIdempotency(key, "scenario", async () => {
    const room = await prisma.room.findUnique({ where: { id: roomId } });
    if (!room) throw new ScenarioError(404, { error: "not_found", message: "Room not found." });
    if (room.status === "down") {
      throw new ScenarioError(409, { error: "illegal_transition", message: `${room.name} is already down.` });
    }
    const occupant = await prisma.patient.findFirst({
      where: { roomId, status: { in: ["called", "in_progress", "waiting", "escalated"] } },
    });
    const openRooms = await prisma.room.count({ where: { locationId: room.locationId, status: "available", id: { not: roomId } } });
    const issue = `${room.name} is down`;
    const why = occupant
      ? `${occupant.name} is assigned to ${room.name}.`
      : "That room cannot take the next patient until it is available again.";
    const action = openRooms > 0
      ? "Call the next patient into another available room with the same provider."
      : "No other room is available. Wait until a room is actually free.";
    const benefit = openRooms > 0
      ? "The queue keeps moving while Room 3 is out."
      : "Staff are not told a room is free when it is not.";
    await prisma.room.update({ where: { id: roomId }, data: { status: "down", downReason: reason } });
    await prisma.event.create({
      data: {
        type: "room.down",
        actor: "staff",
        roomId,
        patientId: occupant?.id ?? null,
        idempotencyKey: key,
        payload: {
          reason,
          issue,
          why_it_matters: why,
          recommended_action: action,
          expected_benefit: benefit,
        },
      },
    });
    return {
      issue,
      why_it_matters: why,
      recommended_action: action,
      expected_benefit: benefit,
      room: { id: room.id, name: room.name, status: "down", down_reason: reason },
      locationId: room.locationId,
      occupantId: occupant?.id ?? null,
      openRooms,
    };
  });
  if (!wrapped.replayed) {
    const waiting = await prisma.patient.findMany({
      where: { locationId: wrapped.result.locationId, status: { in: ["waiting", "escalated"] } },
      select: { id: true },
    });
    const affectedIds = [...(wrapped.result.occupantId ? [wrapped.result.occupantId] : []), ...waiting.map((patient) => patient.id)];
    const delivered = await publish("room.down", key, {
      issue: wrapped.result.issue,
      why_it_matters: wrapped.result.why_it_matters,
      recommended_action: wrapped.result.recommended_action,
      expected_benefit: wrapped.result.expected_benefit,
      room: wrapped.result.room,
      patient: null,
    }, affectedIds);
    if (!delivered) await fillRoomDown(roomId, wrapped.result.occupantId, wrapped.result.openRooms > 0);
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

async function fillRoomDown(roomId: string, occupantId: string | null, hasOpenRoom: boolean) {
  const key = `scenario-result:room.down:${roomId}`;
  await withIdempotency(key, "scenario-fill", async () => {
    const room = await prisma.room.findUnique({ where: { id: roomId } });
    if (!room) return { taskId: null };
    const waiting = await prisma.patient.findMany({ where: { locationId: room.locationId, status: { in: ["waiting", "escalated"] } } });
    for (const patient of waiting) {
      const wait = (patient.waitEstimateMin ?? 20) + 10;
      await prisma.patient.update({
        where: { id: patient.id },
        data: { waitEstimateMin: wait, waitLow: Math.max(0, wait - 8), waitHigh: wait + 12, waitConfidence: "medium", lastSentWaitMin: wait },
      });
      await sendOperational(
        patient.id,
        patient.name,
        `Hi ${patient.name}, an update on your visit: your estimated wait is now about ${wait} minutes. This is an estimate, not a guarantee, and it can change.`,
      );
    }
    if (occupantId && hasOpenRoom) {
      const occupant = await prisma.patient.findUnique({ where: { id: occupantId } });
      const alternate = await prisma.room.findFirst({ where: { locationId: room.locationId, status: "available" }, orderBy: { name: "asc" } });
      if (occupant?.locationId === room.locationId && alternate && (occupant.status === "called" || occupant.status === "in_progress")) {
        await prisma.task.create({
          data: {
            type: "reassign_room",
            requiresApproval: true,
            title: `Move ${occupant.name} out of ${room.name}`,
            rationale: `${room.name} is down and ${alternate.name} is available.`,
            recommendedAction: `Move ${occupant.name} to ${alternate.name}.`,
            expectedBenefit: `${occupant.name} is not left in a room that is down.`,
            payload: { patient_id: occupant.id, from_room_id: roomId, to_room_id: alternate.id },
            patientId: occupant.id,
            createdBy: "system",
          },
        });
      }
    }
    return { ok: true };
  });
}

async function earliestCalled() {
  return prisma.patient.findFirst({
    where: { status: "called" },
    orderBy: { updatedAt: "asc" },
    include: { room: true, provider: true },
  });
}

export async function runNoShow() {
  const called = await earliestCalled();
  if (!called) {
    throw new ScenarioError(409, { error: "no_called_patient", message: "Nobody is currently called. Call a patient before using Patient no-show." });
  }
  const key = `patient.no_show:${called.id}`;
  const wrapped = await withIdempotency(key, "scenario", async () => {
    const patient = await prisma.patient.findUnique({ where: { id: called.id }, include: { room: true, provider: true } });
    if (!patient || patient.status !== "called") {
      throw new ScenarioError(409, { error: "illegal_transition", message: "That patient is no longer called." });
    }
    const issue = `${patient.name} did not arrive when called`;
    const why = patient.room ? `${patient.room.name} was held, and the next patient is still waiting.` : "The next patient is still waiting.";
    const action = "Call the next waiting patient into the free room.";
    const benefit = "The room is free for the next patient.";
    const text = ensureDisclaimer("We released your spot because you were called and did not arrive. Check in at the front desk if you are still here.");
    await prisma.patient.update({
      where: { id: patient.id },
      data: { status: "left", leftReason: "no_show", statusPageText: text, roomId: null },
    });
    await prisma.event.create({
      data: {
        type: "patient.no_show",
        actor: "staff",
        patientId: patient.id,
        roomId: patient.roomId,
        idempotencyKey: key,
        payload: {
          left_reason: "no_show",
          patient_id: patient.id,
          issue,
          why_it_matters: why,
          recommended_action: action,
          expected_benefit: benefit,
        },
      },
    });
    await prisma.event.create({
      data: {
        type: "patient.left",
        actor: "staff",
        patientId: patient.id,
        roomId: patient.roomId,
        idempotencyKey: `${key}:patient.left`,
        payload: { left_reason: "no_show" },
      },
    });
    if (patient.room?.status === "occupied") {
      await prisma.room.update({ where: { id: patient.room.id }, data: { status: "cleaning" } });
      await prisma.event.create({
        data: {
          type: "room.cleaning",
          actor: "staff",
          patientId: patient.id,
          roomId: patient.room.id,
          idempotencyKey: `${key}:room.cleaning`,
          payload: { patient_id: patient.id },
        },
      });
      await prisma.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
      await prisma.event.create({
        data: {
          type: "room.available",
          actor: "staff",
          patientId: patient.id,
          roomId: patient.room.id,
          idempotencyKey: `${key}:room.available`,
          payload: { from_status: "cleaning" },
        },
      });
    }
    if (patient.provider?.status === "with_patient") {
      await prisma.provider.update({ where: { id: patient.provider.id }, data: { status: "available" } });
    }
    return {
      patient_id: patient.id,
      issue,
      why_it_matters: why,
      recommended_action: action,
      expected_benefit: benefit,
      patient: { id: patient.id, name: patient.name, status: "left", left_reason: "no_show" },
      roomId: patient.roomId,
    };
  });
  if (!wrapped.replayed) {
    await publish("patient.no_show", key, {
      issue: wrapped.result.issue,
      why_it_matters: wrapped.result.why_it_matters,
      recommended_action: wrapped.result.recommended_action,
      expected_benefit: wrapped.result.expected_benefit,
      patient: wrapped.result.patient,
      room: null,
    }, [wrapped.result.patient_id]);
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function runNoResponse() {
  const called = await earliestCalled();
  if (!called) {
    throw new ScenarioError(409, { error: "no_called_patient", message: "Nobody is currently called. Call a patient before using Called patient not responding." });
  }
  const key = `patient.no_response:${called.id}`;
  const wrapped = await withIdempotency(key, "scenario", async () => {
    const patient = await prisma.patient.findUnique({ where: { id: called.id }, include: { room: true } });
    if (!patient || patient.status !== "called") {
      throw new ScenarioError(409, { error: "illegal_transition", message: "That patient is no longer called." });
    }
    const issue = `${patient.name} has not arrived after being called`;
    const why = patient.room ? `${patient.room.name} is held while ${patient.name} is still called.` : `${patient.name} is still called and has not arrived.`;
    const action = "Send one reminder, then ask staff before marking a no-show.";
    const benefit = "The spot stays held until staff approve releasing it.";
    await prisma.event.create({
      data: {
        type: "patient.no_response",
        actor: "staff",
        patientId: patient.id,
        roomId: patient.roomId,
        providerId: patient.providerId,
        idempotencyKey: key,
        payload: { patient_id: patient.id, issue, why_it_matters: why, recommended_action: action, expected_benefit: benefit },
      },
    });
    return { patient_id: patient.id, status: "called" as const, issue, why_it_matters: why, recommended_action: action, expected_benefit: benefit, name: patient.name };
  });
  if (!wrapped.replayed) {
    const full = await prisma.patient.findUnique({ where: { id: wrapped.result.patient_id }, include: { room: true, provider: true } });
    const delivered = await publish("patient.no_response", key, {
      issue: wrapped.result.issue,
      why_it_matters: wrapped.result.why_it_matters,
      recommended_action: wrapped.result.recommended_action,
      expected_benefit: wrapped.result.expected_benefit,
      patient: full ? patientWire(full) : null,
      room: null,
    }, [wrapped.result.patient_id]);
    if (!delivered) {
      await withIdempotency(`scenario-result:${key}`, "scenario-fill", async () => {
        await sendOperational(
          wrapped.result.patient_id,
          wrapped.result.name,
          `Hi ${wrapped.result.name}, we're ready for you at Maize Urgent Care. Please come to the front desk so we can hold your spot.`,
        );
        await prisma.task.create({
          data: {
            type: "mark_no_show",
            requiresApproval: true,
            title: `Mark ${wrapped.result.name} as a no-show?`,
            rationale: `${wrapped.result.name} is still called. The reminder was sent. Releasing the spot needs staff approval.`,
            recommendedAction: `Mark ${wrapped.result.name} left with reason no_show, and turn the room over.`,
            expectedBenefit: "The held room can be used for the next patient only after staff agree.",
            payload: { patient_id: wrapped.result.patient_id },
            patientId: wrapped.result.patient_id,
            createdBy: "system",
          },
        });
        return { ok: true };
      });
    }
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function runLongWait() {
  const patient = await prisma.patient.findFirst({
    where: { status: { in: ["waiting", "escalated"] } },
    orderBy: { arrivedAt: "asc" },
  });
  if (!patient) throw new ScenarioError(409, { error: "nobody_waiting", message: "Nobody is waiting, so there is no long wait to flag." });
  const key = `long_wait:${patient.id}`;
  const issue = `${patient.name} has been waiting longer than expected`;
  const why = `${patient.name} is still ${patient.status}. The quoted estimate was about ${patient.waitEstimateMin ?? "unknown"} minutes.`;
  const action = "Offer a reschedule or another location. Do not remove them from the queue unless staff decide that.";
  const benefit = "The patient hears an option while keeping their place.";
  const wrapped = await withIdempotency(key, "scenario", async () => {
    await prisma.event.create({
      data: {
        type: "long_wait",
        actor: "staff",
        patientId: patient.id,
        idempotencyKey: key,
        payload: {
          patient_id: patient.id,
          threshold_minutes: 60,
          quoted_wait_estimate_min: patient.waitEstimateMin,
          issue,
          why_it_matters: why,
          recommended_action: action,
          expected_benefit: benefit,
          triggered_by: "scenario_button",
        },
      },
    });
    return { patient_id: patient.id, name: patient.name, issue, why_it_matters: why, recommended_action: action, expected_benefit: benefit };
  });
  if (!wrapped.replayed) {
    const delivered = await publish("long_wait", key, {
      issue, why_it_matters: why, recommended_action: action, expected_benefit: benefit, patient: null, room: null,
    }, [patient.id]);
    if (!delivered) {
      await withIdempotency(`scenario-result:${key}`, "scenario-fill", async () => {
        await sendOperational(
          patient.id,
          patient.name,
          `Hi ${patient.name}, thanks for your patience. You've been waiting longer than expected, and a staff member is reviewing options. This is an estimate of your situation, not a guarantee of timing.`,
        );
        await prisma.task.create({
          data: {
            type: "offer_reschedule",
            requiresApproval: true,
            title: `Offer ${patient.name} a reschedule`,
            rationale: "The visit has run long in the queue. Offering another time is not a follow-up booking.",
            recommendedAction: `Offer ${patient.name} a chance to reschedule this visit.`,
            expectedBenefit: "The patient hears an option while keeping their place unless they take it.",
            payload: { patient_id: patient.id, location_name: null },
            patientId: patient.id,
            createdBy: "system",
          },
        });
        return { ok: true };
      });
    }
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function runEstimateDrift() {
  const patient = await prisma.patient.findFirst({
    where: { status: { in: ["waiting", "escalated", "called"] } },
    orderBy: { arrivedAt: "asc" },
  });
  if (!patient) throw new ScenarioError(409, { error: "nobody_waiting", message: "Nobody is in the queue, so there is no estimate to compare." });
  const previous = patient.lastSentWaitMin ?? patient.waitEstimateMin ?? 20;
  const next = previous + Math.max(15, Math.round(previous * 0.25) + 1);
  const key = `estimate_drift:${patient.id}:${next}`;
  const issue = `${patient.name}'s wait estimate drifted`;
  const why = `The last estimate sent was about ${previous} minutes. The recalculated estimate is about ${next} minutes.`;
  const action = "Send the updated estimate. Do not guarantee it.";
  const benefit = "The patient sees the newer estimate.";
  const wrapped = await withIdempotency(key, "scenario", async () => {
    await prisma.event.create({
      data: {
        type: "estimate_drift",
        actor: "staff",
        patientId: patient.id,
        idempotencyKey: key,
        payload: {
          patient_id: patient.id,
          previous_wait_estimate_min: previous,
          wait_estimate_min: next,
          issue,
          why_it_matters: why,
          recommended_action: action,
          expected_benefit: benefit,
        },
      },
    });
    return { patient_id: patient.id, name: patient.name, previous, next, issue, why_it_matters: why, recommended_action: action, expected_benefit: benefit };
  });
  if (!wrapped.replayed) {
    const delivered = await publish("estimate_drift", key, {
      issue, why_it_matters: why, recommended_action: action, expected_benefit: benefit,
      previous_wait_estimate_min: previous, wait_estimate_min: next, patient: null, room: null,
    }, [patient.id]);
    if (!delivered) {
      const low = Math.max(0, next - 10);
      const high = next + 15;
      await prisma.patient.update({
        where: { id: patient.id },
        data: { waitEstimateMin: next, waitLow: low, waitHigh: high, waitConfidence: "low", lastSentWaitMin: next },
      });
      await sendOperational(
        patient.id,
        patient.name,
        `Hi ${patient.name}, an update on your visit: your estimated wait is now about ${next} minutes. This is an estimate, not a guarantee, and it can change.`,
      );
    }
  }
  return { ...wrapped.result, replayed: wrapped.replayed };
}

export async function applyScenarioResult(body: Record<string, unknown>, headerKey: string) {
  const event = body.event;
  if (typeof event !== "string" || !SCENARIO_RESULT_EVENTS.has(event)) {
    throw new ScenarioError(400, {
      error: "bad_event",
      message: "event must be provider.late, room.down, patient.no_show, patient.no_response, long_wait, or estimate_drift.",
    });
  }
  const wrapped = await withIdempotency(headerKey, "scenario-callback", async () => {
    const texts = body.status_page_text_by_patient;
    const statusLines =
      texts && typeof texts === "object" && !Array.isArray(texts)
        ? (texts as Record<string, unknown>)
        : {};
    const protectedStatus = new Set(
      Object.entries(statusLines)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([patientId]) => patientId),
    );
    const updates = Array.isArray(body.wait_updates) ? body.wait_updates : [];
    for (const raw of updates) {
      if (!raw || typeof raw !== "object") continue;
      const update = raw as Record<string, unknown>;
      const patientId = typeof update.patient_id === "string" ? update.patient_id : "";
      const wait = Number(update.wait_estimate_min);
      if (!patientId || !Number.isInteger(wait) || wait < 0) continue;
      const confidence = typeof update.confidence === "string" ? update.confidence : null;
      if (confidence && !["low", "medium", "high"].includes(confidence)) {
        throw new ScenarioError(400, { error: "bad_confidence", message: "confidence must be low, medium, or high." });
      }
      await prisma.patient.update({
        where: { id: patientId },
        data: {
          waitEstimateMin: wait,
          waitLow: Number.isInteger(update.wait_low) ? Number(update.wait_low) : undefined,
          waitHigh: Number.isInteger(update.wait_high) ? Number(update.wait_high) : undefined,
          waitConfidence: confidence,
          lastSentWaitMin: wait,
        },
      });
    }
    const taskIds: string[] = [];
    const tasks = Array.isArray(body.tasks) ? body.tasks : [];
    for (const raw of tasks) {
      if (!raw || typeof raw !== "object") continue;
      const task = raw as Record<string, unknown>;
      const type = typeof task.type === "string" ? task.type : "";
      if (!TASK_TYPES.has(type)) continue;
      const payload = task.payload && typeof task.payload === "object" ? task.payload : {};
      const created = await prisma.task.create({
        data: {
          type: type as TaskType,
          requiresApproval: true,
          title: typeof task.title === "string" ? task.title : "Staff decision",
          rationale: typeof task.rationale === "string" ? task.rationale : "",
          recommendedAction: typeof task.recommended_action === "string" ? task.recommended_action : "",
          expectedBenefit: typeof task.expected_benefit === "string" ? task.expected_benefit : "",
          payload: payload as Prisma.InputJsonValue,
          patientId: typeof (payload as { patient_id?: string }).patient_id === "string" ? (payload as { patient_id: string }).patient_id : null,
          createdBy: "grok_comp_bot_2",
        },
      });
      taskIds.push(created.id);
      await prisma.event.create({
        data: {
          type: "task.created",
          actor: "grok_comp_bot_2",
          patientId: created.patientId,
          taskId: created.id,
          idempotencyKey: `${headerKey}:task:${created.id}`,
          payload: { task_type: type, requires_approval: true },
        },
      });
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    for (const raw of messages) {
      if (!raw || typeof raw !== "object") continue;
      const message = raw as Record<string, unknown>;
      if (message.changes_care === true) continue;
      const patientId = typeof message.patient_id === "string" ? message.patient_id : "";
      const text = typeof message.body === "string" ? message.body : "";
      if (!patientId || !text) continue;
      await sendOperational(patientId, "", text, !protectedStatus.has(patientId));
    }
    for (const [patientId, text] of Object.entries(statusLines)) {
      if (typeof text !== "string") continue;
      await prisma.patient.update({
        where: { id: patientId },
        data: { statusPageText: ensureDisclaimer(text) },
      });
    }
    return { event, task_ids: taskIds, ignored: ["called"], replayed: false };
  });
  return { ...wrapped.result, replayed: wrapped.replayed };
}

function payloadOf(value: Prisma.JsonValue | null): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export async function approveScenarioTask(taskId: string, note: string) {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) throw new ScenarioError(404, { error: "not_found", message: "Task not found." });
  if (task.status !== "pending") throw new ScenarioError(409, { error: "task_closed", message: `This task is already ${task.status}.` });
  const payload = payloadOf(task.payload);
  const patientId = task.patientId || (typeof payload.patient_id === "string" ? payload.patient_id : "");
  if (task.type === "reassign_provider") {
    const toId = typeof payload.to_provider_id === "string" ? payload.to_provider_id : "";
    const provider = toId ? await prisma.provider.findUnique({ where: { id: toId } }) : null;
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { locationId: true, careFocus: true } });
    if (!provider || provider.status !== "available" || provider.locationId !== patient?.locationId ||
      !provider.careFocuses.includes(patient?.careFocus ?? "general")) {
      throw new ScenarioError(409, { error: "provider_unavailable", message: "That provider is not available at the patient’s clinic." });
    }
    await prisma.patient.update({ where: { id: patientId }, data: { providerId: provider.id } });
  }
  if (task.type === "reassign_room") {
    const toId = typeof payload.to_room_id === "string" ? payload.to_room_id : "";
    const room = toId ? await prisma.room.findUnique({ where: { id: toId } }) : null;
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, include: { room: true } });
    if (!room || room.status !== "available" || room.locationId !== patient?.locationId) {
      throw new ScenarioError(409, { error: "room_unavailable", message: "That room is not available at the patient’s clinic." });
    }
    if (patient?.room?.status === "occupied") {
      await prisma.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
    }
    await prisma.patient.update({ where: { id: patientId }, data: { roomId: room.id } });
    if (patient && (patient.status === "called" || patient.status === "in_progress")) {
      await prisma.room.update({ where: { id: room.id }, data: { status: "occupied" } });
    }
  }
  if (task.type === "mark_no_show") {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, include: { room: true, provider: true } });
    if (!patient || patient.status !== "called") {
      throw new ScenarioError(409, { error: "illegal_transition", message: "A no-show can only be approved while the patient is still called." });
    }
    await prisma.patient.update({
      where: { id: patientId },
      data: {
        status: "left",
        leftReason: "no_show",
        roomId: null,
        statusPageText: ensureDisclaimer("We released your spot because you were called and did not arrive. Check in at the front desk if you are still here."),
      },
    });
    if (patient.room?.status === "occupied") {
      await prisma.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
    }
    if (patient.provider?.status === "with_patient") {
      await prisma.provider.update({ where: { id: patient.provider.id }, data: { status: "available" } });
    }
  }
  if (task.type === "offer_reschedule") {
    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (patient) {
      await sendOperational(
        patientId,
        patient.name,
        `Hi ${patient.name}, a staff member can help you reschedule this visit. Your status page will update. This is an estimate of timing, not a guarantee.`,
      );
    }
  }
  await prisma.task.update({
    where: { id: taskId },
    data: { status: "approved", decidedBy: "Front desk (synthetic)", decisionNote: note || null, decidedAt: new Date() },
  });
  await prisma.event.create({
    data: {
      type: "task.approved",
      actor: "staff",
      patientId: task.patientId,
      taskId,
      idempotencyKey: `task.approved:${taskId}`,
      payload: { task_type: task.type },
    },
  });
  return { task_id: taskId, status: "approved" as const, applied: task.type, replayed: false };
}

export async function rejectScenarioTask(taskId: string, note: string) {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) throw new ScenarioError(404, { error: "not_found", message: "Task not found." });
  if (task.status !== "pending") throw new ScenarioError(409, { error: "task_closed", message: `This task is already ${task.status}.` });
  await prisma.task.update({
    where: { id: taskId },
    data: { status: "rejected", decidedBy: "Front desk (synthetic)", decisionNote: note || null, decidedAt: new Date() },
  });
  await prisma.event.create({
    data: {
      type: "task.rejected",
      actor: "staff",
      patientId: task.patientId,
      taskId,
      idempotencyKey: `task.rejected:${taskId}`,
      payload: { task_type: task.type },
    },
  });
  return { task_id: taskId, status: "rejected" as const, applied: null, replayed: false };
}

export async function getPulse(locationId?: LocationId) {
  const [recentEvents, allTasks, providers, rooms, patients, drafted] = await Promise.all([
    prisma.event.findMany({ orderBy: { occurredAt: "desc" }, take: 80 }),
    prisma.task.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.provider.findMany(),
    prisma.room.findMany(),
    prisma.patient.findMany(),
    prisma.event.findFirst({ where: { type: "avs.drafted", ...(locationId ? { patient: { locationId } } : {}) }, orderBy: { occurredAt: "desc" } }),
  ]);
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const roomById = new Map(rooms.map((room) => [room.id, room]));
  const patientById = new Map(patients.map((patient) => [patient.id, patient]));
  function locationForEvent(event: (typeof recentEvents)[number]) {
    return eventLocation(event.payload, patientById.get(event.patientId ?? "")?.locationId,
      roomById.get(event.roomId ?? "")?.locationId, providerById.get(event.providerId ?? "")?.locationId);
  }
  function locationForTask(task: (typeof allTasks)[number]) {
    const payload = payloadOf(task.payload);
    return eventLocation(payload, patientById.get(task.patientId ?? String(payload.patient_id ?? ""))?.locationId,
      roomById.get(String(payload.from_room_id ?? ""))?.locationId,
      providerById.get(String(payload.from_provider_id ?? ""))?.locationId);
  }
  const events = locationId ? recentEvents.filter((event) => locationForEvent(event) === locationId) : recentEvents;
  const tasks = locationId ? allTasks.filter((task) => locationForTask(task) === locationId) : allTasks;
  const items: Record<string, unknown>[] = [];
  const used = new Set<string>();

  const late = events.find((event) => event.type === "provider.late");
  if (late?.providerId && providerById.get(late.providerId)?.status === "late") {
    const task = tasks.find((item) => item.type === "reassign_provider" && payloadOf(item.payload).from_provider_id === late.providerId);
    if (!task || task.status === "pending") {
      if (task) used.add(task.id);
      items.push({ ...card(late.type, payloadOf(late.payload), task ?? null), location_id: locationForEvent(late) });
    }
  }
  const down = events.find((event) => event.type === "room.down");
  if (down?.roomId && roomById.get(down.roomId)?.status === "down") {
    items.push({ ...card(down.type, payloadOf(down.payload), null), location_id: locationForEvent(down) });
  }
  const noShow = events.find((event) => event.type === "patient.no_show");
  if (noShow?.patientId && patientById.get(noShow.patientId)?.status === "left") {
    const calledNext = events.some(
      (event) => event.type === "patient.called" && event.occurredAt > noShow.occurredAt && locationForEvent(event) === locationForEvent(noShow),
    );
    const stillWaiting = patients.some(
      (patient) => patient.locationId === locationForEvent(noShow) && (patient.status === "waiting" || patient.status === "escalated"),
    );
    if (!calledNext && stillWaiting) {
      items.push({ ...card(noShow.type, payloadOf(noShow.payload), null), location_id: locationForEvent(noShow) });
    }
  }
  const noResponse = events.find((event) => event.type === "patient.no_response");
  if (noResponse?.patientId && patientById.get(noResponse.patientId)?.status === "called") {
    const task = tasks.find((item) => item.type === "mark_no_show" && item.patientId === noResponse.patientId);
    if (!task || task.status === "pending") {
      if (task) used.add(task.id);
      items.push({ ...card(noResponse.type, payloadOf(noResponse.payload), task ?? null), location_id: locationForEvent(noResponse) });
    }
  }
  const longWait = events.find((event) => event.type === "long_wait");
  if (longWait?.patientId && ["waiting", "escalated"].includes(patientById.get(longWait.patientId)?.status ?? "")) {
    const task = tasks.find((item) => item.type === "offer_reschedule" && item.patientId === longWait.patientId && item.status === "pending");
    if (task) used.add(task.id);
    items.push({ ...card(longWait.type, payloadOf(longWait.payload), task ?? null), location_id: locationForEvent(longWait) });
  }
  const drift = events.find((event) => event.type === "estimate_drift");
  if (drift?.patientId) {
    const patient = patientById.get(drift.patientId);
    if (patient && patient.lastSentWaitMin !== patient.waitEstimateMin) {
      items.push({ ...card(drift.type, payloadOf(drift.payload), null), location_id: locationForEvent(drift) });
    }
  }

  for (const task of tasks) {
    if (task.status !== "pending" || used.has(task.id)) continue;
    items.push({
      kind: task.type,
      issue: task.title,
      why_it_matters: task.rationale,
      recommended_action: task.recommendedAction,
      approval_required: task.requiresApproval,
      expected_benefit: task.expectedBenefit,
      task_id: task.id,
      task_status: task.status,
      task_type: task.type,
      patient_id: task.patientId,
      origin: "automated",
      location_id: locationForTask(task),
    });
  }

  const draftedPayload = payloadOf(drafted?.payload ?? null);
  return {
    call_next_recommendation: typeof draftedPayload.call_next_reason === "string" ? draftedPayload.call_next_reason : null,
    items: items.sort((a, b) => Number(b.task_status === "pending" && b.approval_required === true) - Number(a.task_status === "pending" && a.approval_required === true)),
  };
}

function card(
  kind: string,
  payload: Record<string, unknown>,
  task: { id: string; status: string; type: string; title: string; rationale: string; recommendedAction: string; expectedBenefit: string; requiresApproval: boolean; patientId: string | null } | null,
) {
  return {
    kind,
    issue: task?.title || String(payload.issue || "Clinic update"),
    why_it_matters: task?.rationale || String(payload.why_it_matters || ""),
    recommended_action: task?.recommendedAction || String(payload.recommended_action || ""),
    approval_required: task ? task.requiresApproval : false,
    expected_benefit: task?.expectedBenefit || String(payload.expected_benefit || ""),
    task_id: task?.id ?? null,
    task_status: task?.status ?? null,
    task_type: task?.type ?? null,
    patient_id: task?.patientId ?? (typeof payload.patient_id === "string" ? payload.patient_id : null),
    origin: "automated",
  };
}
