/**
 * Workflow 2. One applier for the bot callback and the local fallback.
 * visit.completed applies the supplied draft, instructions, status line,
 * room turnover, follow-up suggestion, and tasks. followup.reply does not
 * touch the room or the after-visit draft.
 */

import { Actor, Prisma, TaskType } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { withIdempotency } from "@/lib/idempotency";
import { postGrokWebhook } from "@/lib/webhooks";

const FULL_DISCLAIMER = DISCLAIMER;

export class DischargeError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "DischargeError";
    this.status = status;
  }
}

export type DischargeTaskInput = {
  type: string;
  requires_approval?: boolean;
  title: string;
  rationale: string;
  recommended_action: string;
  expected_benefit: string;
  payload?: Record<string, unknown>;
};

export type VisitCompletedBody = {
  avs_draft: string;
  discharge_instructions: string;
  status_page_text: string;
  room_id: string | null;
  room_status_after?: string | null;
  call_next_recommendation?: { apply?: boolean; reason?: string } | null;
  follow_up_suggestion?: { suggested_at?: string; reason?: string } | null;
  tasks?: DischargeTaskInput[];
};

export type DischargeFallbackResult = {
  patient_id: string;
  status: "completed";
  room_status: "available" | null;
  avs_draft_saved: boolean;
  avs_visible_to_patient: false;
  task_ids: string[];
  replayed: boolean;
};

export type FollowUpEffectBody = {
  getting_worse: boolean;
  reply_body: string;
  message_id?: string | null;
  status_page_text?: string | null;
  tasks?: DischargeTaskInput[];
};

export type FollowUpEffectResult = {
  patient_id: string;
  event: "followup.reply";
  getting_worse: boolean;
  task_ids: string[];
  replayed: boolean;
};

const TASK_TYPES = new Set<string>([
  "publish_avs",
  "book_followup",
  "reassign_provider",
  "cancel_visit",
  "reschedule_followup",
  "escalate_beyond_notify",
  "send_care_message",
]);

export function ensureDisclaimer(text: string): string {
  const trimmed = text.trim();
  if (trimmed.includes("If this is an emergency call 911.")) return trimmed;
  return `${trimmed} ${FULL_DISCLAIMER}`;
}

export function followUpReplyKey(patientId: string, gettingWorse: boolean): string {
  return `followup.reply:${patientId}:${gettingWorse ? "worse" : "same"}`;
}

export function followUpEffectKey(patientId: string, gettingWorse: boolean): string {
  return `followup.effect:${patientId}:${gettingWorse ? "worse" : "same"}`;
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function parseVisitCompleted(body: Record<string, unknown>): VisitCompletedBody {
  const roomId = body.room_id;
  const suggestion = asObject(body.follow_up_suggestion);
  const recommendation = asObject(body.call_next_recommendation);
  const tasks = Array.isArray(body.tasks) ? body.tasks.map(parseTask) : [];
  return {
    avs_draft: typeof body.avs_draft === "string" ? body.avs_draft : "",
    discharge_instructions:
      typeof body.discharge_instructions === "string" ? body.discharge_instructions : "",
    status_page_text: typeof body.status_page_text === "string" ? body.status_page_text : "",
    room_id: typeof roomId === "string" ? roomId : null,
    room_status_after:
      typeof body.room_status_after === "string" ? body.room_status_after : null,
    call_next_recommendation: {
      apply: recommendation.apply === true,
      reason: typeof recommendation.reason === "string" ? recommendation.reason : "",
    },
    follow_up_suggestion: {
      suggested_at: typeof suggestion.suggested_at === "string" ? suggestion.suggested_at : undefined,
      reason: typeof suggestion.reason === "string" ? suggestion.reason : undefined,
    },
    tasks,
  };
}

function parseTask(value: unknown): DischargeTaskInput {
  const task = asObject(value);
  return {
    type: typeof task.type === "string" ? task.type : "",
    requires_approval: task.requires_approval !== false,
    title: typeof task.title === "string" ? task.title : "Staff decision",
    rationale: typeof task.rationale === "string" ? task.rationale : "",
    recommended_action:
      typeof task.recommended_action === "string" ? task.recommended_action : "",
    expected_benefit:
      typeof task.expected_benefit === "string" ? task.expected_benefit : "",
    payload: asObject(task.payload),
  };
}

export async function applyVisitCompleted(
  patientId: string,
  idempotencyKey: string,
  body: VisitCompletedBody,
  actor: Actor = "grok_comp_bot_2",
): Promise<DischargeFallbackResult> {
  if (!body.avs_draft.trim() || !body.discharge_instructions.trim() || !body.status_page_text.trim()) {
    throw new DischargeError(
      400,
      "avs_draft, discharge_instructions, and status_page_text are required.",
    );
  }
  if (body.room_id && body.room_status_after && body.room_status_after !== "available") {
    throw new DischargeError(400, "room_status_after must be available.");
  }

  const wrapped = await withIdempotency(idempotencyKey, "discharge", () =>
    writeVisitCompleted(patientId, idempotencyKey, body, actor),
  );
  return { ...wrapped.result, replayed: wrapped.replayed };
}

async function writeVisitCompleted(
  patientId: string,
  key: string,
  body: VisitCompletedBody,
  actor: Actor,
): Promise<Omit<DischargeFallbackResult, "replayed">> {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    include: { visit: true },
  });
  if (!patient?.visit) throw new DischargeError(404, "Visit not found.");
  if (patient.status !== "completed") {
    throw new DischargeError(409, "Discharge runs only after the visit is completed.");
  }

  const avsDraft = ensureDisclaimer(body.avs_draft);
  const instructions = ensureDisclaimer(body.discharge_instructions);
  const statusText = ensureDisclaimer(body.status_page_text);
  const reason =
    body.call_next_recommendation?.reason?.trim() ||
    "After red flags are acknowledged, call the waiting patient with the lowest ESI, then the earliest arrival.";
  const suggestedAt = body.follow_up_suggestion?.suggested_at
    ? new Date(body.follow_up_suggestion.suggested_at)
    : null;
  if (suggestedAt && Number.isNaN(suggestedAt.getTime())) {
    throw new DischargeError(400, "follow_up_suggestion.suggested_at is not a valid time.");
  }

  await prisma.visit.update({
    where: { id: patient.visit.id },
    data: {
      avsDraft,
      dischargeInstructions: instructions,
      followUpSuggestedAt: suggestedAt,
    },
  });
  await prisma.patient.update({
    where: { id: patientId },
    data: { statusPageText: statusText },
  });

  await appendEvent({
    type: "avs.drafted",
    actor,
    patientId,
    idempotencyKey: key,
    payload: { avs_draft: avsDraft, call_next_reason: reason },
  });
  await appendEvent({
    type: "followup.suggested",
    actor,
    patientId,
    idempotencyKey: `${key}:followup.suggested`,
    payload: { suggested_at: suggestedAt ? suggestedAt.toISOString() : null },
  });
  await appendEvent({
    type: "patient.status_page_updated",
    actor,
    patientId,
    idempotencyKey: `${key}:status`,
    payload: { status_page_text: statusText },
  });

  let roomStatus: "available" | null = null;
  if (body.room_id) {
    const room = await prisma.room.findUnique({ where: { id: body.room_id } });
    if (!room) throw new DischargeError(404, "Room not found.");
    if (room.status !== "down") {
      await prisma.room.update({ where: { id: room.id }, data: { status: "cleaning" } });
      await appendEvent({
        type: "room.cleaning",
        actor,
        patientId,
        roomId: room.id,
        idempotencyKey: `${key}:room.cleaning`,
        payload: { patient_id: patientId },
      });
      await prisma.room.update({ where: { id: room.id }, data: { status: "available" } });
      await appendEvent({
        type: "room.available",
        actor,
        patientId,
        roomId: room.id,
        idempotencyKey: `${key}:room.available`,
        payload: { from_status: "cleaning" },
      });
    }
    await prisma.patient.update({ where: { id: patientId }, data: { roomId: null } });
    roomStatus = room.status === "down" ? null : "available";
  }

  const taskIds: string[] = [];
  for (const task of body.tasks ?? []) {
    if (!TASK_TYPES.has(task.type)) continue;
    const created = await prisma.task.create({
      data: {
        type: task.type as TaskType,
        requiresApproval: true,
        title: task.title,
        rationale: task.rationale,
        recommendedAction: task.recommended_action,
        expectedBenefit: task.expected_benefit,
        payload: (task.payload ?? { patient_id: patientId }) as Prisma.InputJsonValue,
        patientId,
        createdBy: actor,
      },
    });
    taskIds.push(created.id);
    await appendEvent({
      type: "task.created",
      actor,
      patientId,
      taskId: created.id,
      idempotencyKey: `${key}:task:${created.id}`,
      payload: { task_type: task.type, requires_approval: true },
    });
  }

  const message = await prisma.message.create({
    data: {
      patientId,
      direction: "outbound",
      channel: "in_app",
      changesCare: false,
      status: "sent",
      sentAt: new Date(),
      body: `Hi ${patient.name}, how are you feeling after your visit? You can reply that you feel about the same, or that you feel worse. ${FULL_DISCLAIMER}`,
    },
  });
  await appendEvent({
    type: "followup.sent",
    actor: "system",
    patientId,
    idempotencyKey: `${key}:followup.sent`,
    payload: { message_id: message.id, changes_care: false },
  });

  return {
    patient_id: patientId,
    status: "completed",
    room_status: roomStatus,
    avs_draft_saved: true,
    avs_visible_to_patient: false,
    task_ids: taskIds,
  };
}

export async function runDischargeFallback(input: {
  patientId: string;
  idempotencyKey: string;
}): Promise<DischargeFallbackResult> {
  const patient = await prisma.patient.findUnique({
    where: { id: input.patientId },
    include: { room: true },
  });
  if (!patient) throw new DischargeError(404, "Patient not found.");
  const area = patient.bodyArea ? ` (${patient.bodyArea})` : "";
  const suggested = new Date(Date.now() + 24 * 60 * 60 * 1000);
  suggested.setUTCHours(15, 0, 0, 0);
  return applyVisitCompleted(
    input.patientId,
    input.idempotencyKey,
    {
      avs_draft: `You were seen for ${patient.symptoms.trim()}${area}. Rest today. Come back or call 911 if symptoms get worse. ${FULL_DISCLAIMER}`,
      discharge_instructions: `Rest today. Return if symptoms worsen. ${FULL_DISCLAIMER}`,
      status_page_text: `Your visit is finished. A summary will appear here after the clinic reviews it. ${FULL_DISCLAIMER}`,
      room_id: patient.roomId,
      room_status_after: patient.roomId ? "available" : null,
      call_next_recommendation: {
        apply: false,
        reason:
          "After red flags are acknowledged, call the waiting patient with the lowest ESI, then the earliest arrival.",
      },
      follow_up_suggestion: {
        suggested_at: suggested.toISOString(),
        reason: "Check how they feel the next day.",
      },
      tasks: [
        {
          type: "publish_avs",
          requires_approval: true,
          title: "Publish after-visit summary",
          rationale: "The patient must not see the summary until staff approve or edit it.",
          recommended_action: "Approve the draft, or edit it, then publish.",
          expected_benefit: "The patient leaves with plain-language instructions.",
          payload: { patient_id: input.patientId },
        },
        {
          type: "book_followup",
          requires_approval: true,
          title: "Book follow-up",
          rationale: "A slot was suggested. Booking it is a staff decision.",
          recommended_action: `Book ${suggested.toISOString()}, or reject.`,
          expected_benefit: `Someone checks on ${patient.name} the next day.`,
          payload: { patient_id: input.patientId, suggested_at: suggested.toISOString() },
        },
      ],
    },
    "system",
  );
}

export async function applyFollowUpReply(input: {
  patientId: string;
  idempotencyKey: string;
  gettingWorse: boolean;
  body: string;
  messageId?: string | null;
  statusPageText?: string | null;
  tasks?: DischargeTaskInput[];
  actor?: Actor;
}): Promise<FollowUpEffectResult> {
  const actor = input.actor ?? "grok_comp_bot_2";
  const wrapped = await withIdempotency(input.idempotencyKey, "followup-effect", () =>
    writeFollowUpEffect(input, actor),
  );
  return { ...wrapped.result, replayed: wrapped.replayed };
}

async function writeFollowUpEffect(
  input: {
    patientId: string;
    idempotencyKey: string;
    gettingWorse: boolean;
    body: string;
    messageId?: string | null;
    statusPageText?: string | null;
    tasks?: DischargeTaskInput[];
  },
  actor: Actor,
): Promise<Omit<FollowUpEffectResult, "replayed">> {
  const patient = await prisma.patient.findUnique({
    where: { id: input.patientId },
    include: { visit: true },
  });
  if (!patient?.visit) throw new DischargeError(404, "Visit not found.");

  const statusText = ensureDisclaimer(
    input.statusPageText?.trim() ||
      (input.gettingWorse
        ? "We logged your reply. A staff member will review it."
        : "We logged that you feel about the same."),
  );
  await prisma.patient.update({
    where: { id: input.patientId },
    data: { statusPageText: statusText },
  });
  if (input.gettingWorse) {
    await prisma.visit.update({
      where: { id: patient.visit.id },
      data: { gettingWorse: true },
    });
  }
  await appendEvent({
    type: "followup.reply",
    actor,
    patientId: input.patientId,
    idempotencyKey: input.idempotencyKey,
    payload: { getting_worse: input.gettingWorse, body: input.body },
  });
  await appendEvent({
    type: "patient.status_page_updated",
    actor,
    patientId: input.patientId,
    idempotencyKey: `${input.idempotencyKey}:status`,
    payload: { status_page_text: statusText },
  });

  const taskIds: string[] = [];
  if (input.gettingWorse) {
    const provided = (input.tasks ?? []).filter((task) => task.type === "escalate_beyond_notify");
    const tasks =
      provided.length > 0
        ? provided
        : [
            {
              type: "escalate_beyond_notify",
              requires_approval: true,
              title: `${patient.name} says they feel worse`,
              rationale:
                "The reply says symptoms feel worse. The next step must not change care unless staff approve it.",
              recommended_action: "Review the reply. Reject it to leave care unchanged.",
              expected_benefit: "Staff see the reply. No care-changing message is sent.",
              payload: {
                patient_id: input.patientId,
                message_id: input.messageId ?? null,
                getting_worse: true,
                reply_body: input.body,
              },
            },
          ];
    for (const task of tasks) {
      const payload = {
        patient_id: input.patientId,
        message_id: input.messageId ?? task.payload?.message_id ?? null,
        getting_worse: true,
        reply_body: input.body,
        ...(task.payload ?? {}),
      };
      const created = await prisma.task.create({
        data: {
          type: "escalate_beyond_notify",
          requiresApproval: true,
          title: task.title,
          rationale: task.rationale,
          recommendedAction: task.recommended_action,
          expectedBenefit: task.expected_benefit,
          payload: payload as Prisma.InputJsonValue,
          patientId: input.patientId,
          createdBy: actor,
        },
      });
      taskIds.push(created.id);
      await appendEvent({
        type: "task.created",
        actor,
        patientId: input.patientId,
        taskId: created.id,
        idempotencyKey: `${input.idempotencyKey}:task:${created.id}`,
        payload: { task_type: "escalate_beyond_notify", requires_approval: true },
      });
    }
  }

  return {
    patient_id: input.patientId,
    event: "followup.reply",
    getting_worse: input.gettingWorse,
    task_ids: taskIds,
  };
}

export async function receiveFollowUpReply(input: {
  patientId: string;
  gettingWorse: boolean;
  body: string;
}): Promise<{ message_id: string; effect: FollowUpEffectResult | null; pending_callback: boolean }> {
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
    messageId: stored.result.message_id,
    actor: "system",
  });
  return { message_id: stored.result.message_id, effect, pending_callback: false };
}
