import { Actor, Prisma, TaskType } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { withIdempotency } from "@/lib/idempotency";
import { ApiError } from "@/lib/staff/http";
import { recordEvent } from "@/lib/staff/recordEvent";
import { postGrokWebhook } from "@/lib/webhooks";

/**
 * Workflow 2. SPEC.md §5.
 * `runDischargeFallback` runs when `GROKBOT_DISCHARGE_WEBHOOK_URL` is unset
 * or the POST is not a 2xx. It writes the same rows the callback writes.
 * `applyFollowUpReply` records a follow-up reply. A worse reply sets
 * `Visit.gettingWorse`. Escalate-beyond-notify is added with the scenario pass.
 */

export type DischargeFallbackInput = {
  patientId: string;
  /** Header value, for example `discharge:pat_syn_alex`. */
  idempotencyKey: string;
};

export type DischargeFallbackResult = {
  patientId: string;
  status: "completed";
  roomStatus: "available" | null;
  avsDraftSaved: boolean;
  avsVisibleToPatient: false;
  taskIds: string[];
  replayed: boolean;
};

export type FollowUpReplyInput = {
  patientId: string;
  gettingWorse: boolean;
  body: string;
  /** Header value, for example `followup.reply:pat_syn_alex`. */
  idempotencyKey: string;
};

export type FollowUpReplyResult = {
  patientId: string;
  gettingWorse: boolean;
  replayed: boolean;
};

type DischargeActor = Extract<Actor, "system" | "grok_comp_bot_2">;

export async function runDischargeFallback(
  input: DischargeFallbackInput,
): Promise<DischargeFallbackResult> {
  const patient = await prisma.patient.findUnique({ where: { id: input.patientId } });
  if (!patient) {
    throw new ApiError(404, "not_found", `Patient ${input.patientId} was not found.`);
  }
  const outcome = await withIdempotency(input.idempotencyKey, "discharge", async () => {
    const applied = await applyDischarge({
      patientId: input.patientId,
      idempotencyKey: input.idempotencyKey,
      actor: "system",
      body: fallbackBody(patient),
    });
    return { ...applied, replayed: false as const };
  });
  return { ...outcome.result, replayed: outcome.replayed };
}

export async function runDischargeCallback(input: {
  patientId: string;
  idempotencyKey: string;
  body: Record<string, unknown>;
}): Promise<DischargeFallbackResult> {
  if (input.body.is_diagnosis === true) {
    throw new ApiError(400, "invalid_body", "is_diagnosis must be false.");
  }
  const outcome = await withIdempotency(input.idempotencyKey, "discharge", async () => {
    const applied = await applyDischarge({
      patientId: input.patientId,
      idempotencyKey: input.idempotencyKey,
      actor: "grok_comp_bot_2",
      body: input.body,
    });
    return { ...applied, replayed: false as const };
  });
  return { ...outcome.result, replayed: outcome.replayed };
}

/** Snake-case body the discharge callback returns. SPEC.md §5. */
export function dischargeHttpBody(result: DischargeFallbackResult) {
  return {
    patient_id: result.patientId,
    status: result.status,
    room_status: result.roomStatus,
    avs_draft_saved: result.avsDraftSaved,
    avs_visible_to_patient: result.avsVisibleToPatient,
    task_ids: result.taskIds,
    replayed: result.replayed,
  };
}

export async function deliverDischarge(
  patientId: string,
): Promise<{ mode: "webhook"; status: number } | { mode: "fallback"; result: DischargeFallbackResult }> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    include: { room: true, provider: true },
  });
  if (!patient) {
    throw new ApiError(404, "not_found", `Patient ${patientId} was not found.`);
  }

  const idempotencyKey = `visit.completed:${patientId}`;
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const body = {
    event: "visit.completed",
    idempotency_key: idempotencyKey,
    occurred_at: new Date().toISOString(),
    callback_url: `${base}/api/patients/${patientId}/discharge`,
    patient: {
      id: patient.id,
      name: patient.name,
      age: patient.age,
      status: "completed",
      esi_level: patient.esiLevel,
      esi_level_original: patient.esiLevelOriginal,
      symptoms: patient.symptoms,
      body_area: patient.bodyArea,
      triage_reason: patient.triageReason,
      room: patient.room
        ? { id: patient.room.id, name: patient.room.name, status: patient.room.status }
        : null,
      provider: patient.provider
        ? { id: patient.provider.id, name: patient.provider.name, status: patient.provider.status }
        : null,
    },
  };

  try {
    const posted = await postGrokWebhook({
      env: "GROKBOT_DISCHARGE_WEBHOOK_URL",
      idempotencyKey,
      body,
    });
    if (posted.delivered && posted.status >= 200 && posted.status < 300) {
      return { mode: "webhook", status: posted.status };
    }
  } catch {
    // A thrown fetch is not a delivery. Fall through to the local module.
  }

  const result = await runDischargeFallback({
    patientId,
    idempotencyKey: `discharge:${patientId}`,
  });
  return { mode: "fallback", result };
}

export async function applyFollowUpReply(
  input: FollowUpReplyInput,
): Promise<FollowUpReplyResult> {
  const outcome = await withIdempotency(input.idempotencyKey, "discharge", async () => {
    const visit = await prisma.visit.findUnique({ where: { patientId: input.patientId } });
    if (!visit) {
      throw new ApiError(404, "not_found", `Visit for ${input.patientId} was not found.`);
    }
    if (input.gettingWorse) {
      await prisma.visit.update({
        where: { patientId: input.patientId },
        data: { gettingWorse: true },
      });
      const existing = await prisma.task.findFirst({
        where: { patientId: input.patientId, type: "escalate_beyond_notify", status: "pending" },
      });
      if (!existing) {
        const task = await prisma.task.create({
          data: {
            type: "escalate_beyond_notify",
            status: "pending",
            requiresApproval: true,
            title: "Do not change care from this reply",
            rationale:
              "A worse reply is not a reason to tell the patient to leave or to contact emergency services for them.",
            recommendedAction: "Reject this unless staff decide a care-changing step is needed.",
            expectedBenefit: "The patient is not sent away unless staff choose that.",
            payload: { patient_id: input.patientId },
            patientId: input.patientId,
            createdBy: "system",
          },
        });
        await appendEvent({
          type: "task.created",
          actor: "system",
          patientId: input.patientId,
          taskId: task.id,
          idempotencyKey: `${input.idempotencyKey}:task`,
          payload: { task_type: "escalate_beyond_notify", requires_approval: true },
        });
      }
    }
    await appendEvent({
      type: "followup.reply",
      actor: "patient",
      patientId: input.patientId,
      idempotencyKey: input.idempotencyKey,
      payload: { getting_worse: input.gettingWorse, body: input.body },
    });
    return {
      patientId: input.patientId,
      gettingWorse: input.gettingWorse,
      replayed: false as const,
    };
  });
  return { ...outcome.result, replayed: outcome.replayed };
}

async function applyDischarge(input: {
  patientId: string;
  idempotencyKey: string;
  actor: DischargeActor;
  body: Record<string, unknown>;
}): Promise<Omit<DischargeFallbackResult, "replayed">> {
  const avsDraft = requireText(input.body.avs_draft, "avs_draft");
  const dischargeInstructions = requireText(
    input.body.discharge_instructions,
    "discharge_instructions",
  );
  const statusPageText =
    typeof input.body.status_page_text === "string" && input.body.status_page_text.trim()
      ? input.body.status_page_text.trim()
      : `Your visit is finished. A summary will appear here after the clinic reviews it. ${DISCLAIMER}`;

  const patient = await prisma.patient.findUnique({
    where: { id: input.patientId },
    include: { visit: true },
  });
  if (!patient || !patient.visit) {
    throw new ApiError(404, "not_found", `Patient ${input.patientId} was not found.`);
  }
  if (patient.status !== "completed") {
    throw new ApiError(
      409,
      "illegal_transition",
      "Discharge runs only after the visit is completed.",
    );
  }

  const roomId = resolveRoomId(input.body, patient.roomId);
  const suggestedAt = readSuggestedAt(input.body.follow_up_suggestion);
  const callNextReason = readCallNextReason(input.body.call_next_recommendation);
  const tasks = readTasks(input.body.tasks, input.patientId, suggestedAt);

  const taskIds = await prisma.$transaction(async (tx) => {
    await tx.visit.update({
      where: { patientId: input.patientId },
      data: {
        avsDraft,
        dischargeInstructions,
        followUpSuggestedAt: suggestedAt,
      },
    });
    await tx.patient.update({
      where: { id: input.patientId },
      data: { statusPageText },
    });

    await recordEvent(tx, {
      type: "avs.drafted",
      actor: input.actor,
      patientId: input.patientId,
      idempotencyKey: input.idempotencyKey,
      payload: {
        avs_draft: avsDraft,
        ...(typeof input.body.reasoning === "string" && input.body.reasoning.trim() ? { reasoning: input.body.reasoning.trim().slice(0, 1200) } : {}),
      },
    });
    await recordEvent(tx, {
      type: "followup.suggested",
      actor: input.actor,
      patientId: input.patientId,
      idempotencyKey: `${input.idempotencyKey}:followup`,
      payload: {
        suggested_at: suggestedAt?.toISOString() ?? null,
        ...(callNextReason ? { call_next_recommendation: callNextReason } : {}),
      },
    });
    await recordEvent(tx, {
      type: "patient.status_page_updated",
      actor: input.actor,
      patientId: input.patientId,
      idempotencyKey: `${input.idempotencyKey}:status-page`,
      payload: { status_page_text: statusPageText },
    });

    let roomStatus: "available" | null = null;
    if (roomId) {
      roomStatus = await turnRoomOver(tx, {
        roomId,
        patientId: input.patientId,
        actor: input.actor,
        key: input.idempotencyKey,
      });
    }

    const ids: string[] = [];
    for (const task of tasks) {
      const existing = await tx.task.findFirst({
        where: { patientId: input.patientId, type: task.type, status: "pending" },
      });
      if (existing) {
        ids.push(existing.id);
        continue;
      }
      const created = await tx.task.create({
        data: {
          type: task.type,
          status: "pending",
          requiresApproval: task.requiresApproval,
          title: task.title,
          rationale: task.rationale,
          recommendedAction: task.recommendedAction,
          expectedBenefit: task.expectedBenefit,
          payload: task.payload,
          patientId: input.patientId,
          createdBy: input.actor,
        },
      });
      ids.push(created.id);
      await recordEvent(tx, {
        type: "task.created",
        actor: input.actor,
        patientId: input.patientId,
        taskId: created.id,
        idempotencyKey: `${input.idempotencyKey}:task:${task.type}`,
        payload: { task_type: task.type, requires_approval: task.requiresApproval },
      });
    }

    return { ids, roomStatus };
  });

  return {
    patientId: input.patientId,
    status: "completed",
    roomStatus: taskIds.roomStatus,
    avsDraftSaved: true,
    avsVisibleToPatient: false,
    taskIds: taskIds.ids,
  };
}

async function turnRoomOver(
  tx: Prisma.TransactionClient,
  input: { roomId: string; patientId: string; actor: DischargeActor; key: string },
): Promise<"available" | null> {
  const room = await tx.room.findUnique({ where: { id: input.roomId } });
  if (!room) {
    throw new ApiError(404, "not_found", `Room ${input.roomId} was not found.`);
  }

  let freed = room.status === "available";
  if (room.status === "occupied") {
    await tx.room.update({ where: { id: room.id }, data: { status: "cleaning" } });
    await recordEvent(tx, {
      type: "room.cleaning",
      actor: input.actor,
      patientId: input.patientId,
      roomId: room.id,
      idempotencyKey: `${input.key}:room-cleaning`,
      payload: { patient_id: input.patientId },
    });
    await tx.room.update({ where: { id: room.id }, data: { status: "available" } });
    await recordEvent(tx, {
      type: "room.available",
      actor: input.actor,
      patientId: input.patientId,
      roomId: room.id,
      idempotencyKey: `${input.key}:room-available`,
      payload: { from_status: "cleaning" },
    });
    freed = true;
  } else if (room.status === "cleaning") {
    await tx.room.update({ where: { id: room.id }, data: { status: "available" } });
    await recordEvent(tx, {
      type: "room.available",
      actor: input.actor,
      patientId: input.patientId,
      roomId: room.id,
      idempotencyKey: `${input.key}:room-available`,
      payload: { from_status: "cleaning" },
    });
    freed = true;
  }

  await tx.patient.updateMany({
    where: { id: input.patientId, roomId: room.id },
    data: { roomId: null },
  });
  return freed ? "available" : null;
}

function fallbackBody(patient: {
  id: string;
  name: string;
  symptoms: string;
  roomId: string | null;
  arrivedAt: Date;
}): Record<string, unknown> {
  const symptom = patient.symptoms.trim().replace(/\.$/, "");
  const lowered = symptom ? symptom.charAt(0).toLowerCase() + symptom.slice(1) : "this visit";
  const suggestedAt = suggestedFollowUpIso(patient.arrivedAt);
  return {
    avs_draft: `You were seen for ${lowered}. Rest today. Come back or call 911 if symptoms get worse. This is not a diagnosis.`,
    discharge_instructions: "Rest today. Return if symptoms worsen.",
    reasoning: "Local rules (Grok not used): a template summary built from the reason for visit, with standard return-if-worse advice and a next-morning follow-up suggestion. Staff should review and edit before publishing.",
    status_page_text: `Your visit is finished. A summary will appear here after the clinic reviews it. ${DISCLAIMER}`,
    room_id: patient.roomId,
    room_status_after: "available",
    call_next_recommendation: {
      apply: false,
      reason:
        "After red flags are acknowledged, call the waiting patient with the lowest ESI, then the earliest arrival.",
    },
    follow_up_suggestion: {
      suggested_at: suggestedAt,
      reason: "Check whether the symptoms have eased.",
    },
    tasks: [
      {
        type: "publish_avs",
        requires_approval: true,
        title: "Publish after-visit summary",
        rationale: "The patient must not see the summary until staff approve or edit it.",
        recommended_action: "Approve the draft, or edit it, then publish.",
        expected_benefit: "The patient leaves with plain-language instructions.",
        payload: { patient_id: patient.id },
      },
      {
        type: "book_followup",
        requires_approval: true,
        title: "Book follow-up",
        rationale: "A slot was suggested. Booking it is a staff decision.",
        recommended_action: `Book ${suggestedAt}, or reject.`,
        expected_benefit: `Someone checks on ${patient.name}.`,
        payload: { patient_id: patient.id, suggested_at: suggestedAt },
      },
    ],
  };
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ApiError(400, "invalid_body", `${field} is required.`);
  }
  return value.trim();
}

function resolveRoomId(body: Record<string, unknown>, current: string | null): string | null {
  if (!Object.prototype.hasOwnProperty.call(body, "room_id")) return current;
  if (body.room_id == null) return null;
  if (typeof body.room_id === "string" && body.room_id.trim()) return body.room_id.trim();
  throw new ApiError(400, "invalid_body", "room_id must be a string or null.");
}

function readSuggestedAt(value: unknown): Date | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = (value as Record<string, unknown>).suggested_at;
  if (typeof raw !== "string") return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function readCallNextReason(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const reason = (value as Record<string, unknown>).reason;
  return typeof reason === "string" && reason.trim() ? reason.trim() : null;
}

function readTasks(
  value: unknown,
  patientId: string,
  suggestedAt: Date | null,
): Array<{
  type: TaskType;
  requiresApproval: boolean;
  title: string;
  rationale: string;
  recommendedAction: string;
  expectedBenefit: string;
  payload: Prisma.InputJsonObject;
}> {
  if (!Array.isArray(value)) return [];
  const tasks: Array<{
    type: TaskType;
    requiresApproval: boolean;
    title: string;
    rationale: string;
    recommendedAction: string;
    expectedBenefit: string;
    payload: Prisma.InputJsonObject;
  }> = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (row.type !== "publish_avs" && row.type !== "book_followup") continue;
    const payload: Record<string, Prisma.InputJsonValue | null> =
      row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
        ? { ...(row.payload as Record<string, Prisma.InputJsonValue | null>) }
        : { patient_id: patientId };
    if (row.type === "book_followup" && suggestedAt && payload.suggested_at == null) {
      payload.suggested_at = suggestedAt.toISOString();
    }
    tasks.push({
      type: row.type,
      requiresApproval: row.requires_approval !== false,
      title: textOr(row.title, row.type === "publish_avs" ? "Publish after-visit summary" : "Book follow-up"),
      rationale: textOr(row.rationale, "Staff decide whether to apply this."),
      recommendedAction: textOr(row.recommended_action, "Approve or reject."),
      expectedBenefit: textOr(row.expected_benefit, "The clinic stays in charge of the next step."),
      payload: payload as Prisma.InputJsonObject,
    });
  }
  return tasks;
}

function textOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/** Next calendar day at 10:00 America/Detroit, with the zone offset. */
export function suggestedFollowUpIso(from: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Detroit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(from);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return zonedIso(
    next.getUTCFullYear(),
    next.getUTCMonth() + 1,
    next.getUTCDate(),
    10,
    0,
  );
}

function zonedIso(year: number, month: number, day: number, hour: number, minute: number): string {
  const utcGuess = Date.UTC(year, month - 1, day, hour + 5, minute, 0);
  const offset = detroitOffsetMinutes(new Date(utcGuess));
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00${sign}${hh}:${mm}`;
}

export class DischargeError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "DischargeError";
    this.status = status;
  }
}

export function followUpReplyKey(patientId: string, gettingWorse: boolean): string {
  return `followup.reply:${patientId}:${gettingWorse ? "worse" : "same"}`;
}

export function followUpEffectKey(patientId: string, gettingWorse: boolean): string {
  return `followup.effect:${patientId}:${gettingWorse ? "worse" : "same"}`;
}

/** Patient follow-up reply already on main. Uses this branch's applyFollowUpReply when the webhook is not delivered. */
export async function receiveFollowUpReply(input: {
  patientId: string;
  gettingWorse: boolean;
  body: string;
}): Promise<{
  message_id: string;
  effect: FollowUpReplyResult | null;
  pending_callback: boolean;
}> {
  const patient = await prisma.patient.findUnique({ where: { id: input.patientId } });
  if (!patient) throw new DischargeError(404, "Patient not found.");
  if (patient.status !== "completed") {
    throw new DischargeError(409, "A follow-up reply is available after the visit is completed.");
  }
  const inboundKey = followUpReplyKey(input.patientId, input.gettingWorse);
  const stored = await withIdempotency(inboundKey, "followup-inbound", async () => {
    const message = await prisma.message.create({
      data: {
        patientId: input.patientId,
        direction: "inbound",
        channel: "in_app",
        changesCare: false,
        status: "sent",
        sentAt: new Date(),
        body: input.body,
      },
    });
    return { message_id: message.id };
  });

  if (stored.replayed) {
    return { message_id: stored.result.message_id, effect: null, pending_callback: false };
  }

  const callbackUrl = `${(process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "")}/api/patients/${input.patientId}/discharge`;
  let delivered = false;
  try {
    const posted = await postGrokWebhook({
      env: "GROKBOT_DISCHARGE_WEBHOOK_URL",
      idempotencyKey: inboundKey,
      body: {
        event: "followup.reply",
        idempotency_key: inboundKey,
        callback_url: callbackUrl,
        patient_id: input.patientId,
        message_id: stored.result.message_id,
        getting_worse: input.gettingWorse,
        body: input.body,
      },
    });
    delivered = posted.delivered && posted.status >= 200 && posted.status < 300;
  } catch {
    delivered = false;
  }

  if (delivered) {
    return { message_id: stored.result.message_id, effect: null, pending_callback: true };
  }

  const effect = await applyFollowUpReply({
    patientId: input.patientId,
    idempotencyKey: followUpEffectKey(input.patientId, input.gettingWorse),
    gettingWorse: input.gettingWorse,
    body: input.body,
  });
  return { message_id: stored.result.message_id, effect, pending_callback: false };
}

function detroitOffsetMinutes(instant: Date): number {
  const zone = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Detroit",
    timeZoneName: "shortOffset",
    hour: "2-digit",
  })
    .formatToParts(instant)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(zone ?? "");
  if (!match) return -300;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] ?? "0"));
}
