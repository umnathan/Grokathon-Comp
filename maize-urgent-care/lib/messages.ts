import { randomUUID } from "node:crypto";

import type { Message, PatientStatus } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { findRedFlags } from "@/lib/triage";

/** Patients can message the front desk from check-in until the visit closes. */
const PATIENT_CAN_MESSAGE: PatientStatus[] = [
  "checked_in",
  "triaging",
  "waiting",
  "escalated",
  "called",
  "in_progress",
  "completed",
];
/** Waiting-room statuses where an urgent message re-flags the patient. */
const PRE_ROOM: PatientStatus[] = ["checked_in", "triaging", "waiting", "escalated"];

/** Extra phrases a waiting patient might type in a message. Matched case-insensitively. */
const URGENT_MESSAGE_PHRASES = [
  "chest pain",
  "can't breathe",
  "cannot breathe",
  "can not breathe",
  "passing out",
  "passed out",
  "bleeding a lot",
  "lots of blood",
  "worse",
];

export const MESSAGE_MAX_LENGTH = 500;
const MAX_PATIENT_MESSAGES = 20;

export type MessageSender = "patient" | "staff" | "grok" | "clinic";

export type ThreadMessage = {
  id: string;
  direction: "inbound" | "outbound";
  sender: MessageSender;
  body: string;
  sentAt: string;
  changesCare: boolean;
};

export class MessageError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "MessageError";
  }
}

function senderOf(row: Pick<Message, "direction" | "sender">): MessageSender {
  if (row.direction === "inbound") return "patient";
  if (row.sender === "staff" || row.sender === "grok") return row.sender;
  return "clinic";
}

export function toThreadMessage(row: Message): ThreadMessage {
  return {
    id: row.id,
    direction: row.direction,
    sender: senderOf(row),
    body: row.body,
    sentAt: (row.sentAt ?? row.createdAt).toISOString(),
    changesCare: row.changesCare,
  };
}

/** Sent messages only, oldest first. Drafts and pending approvals stay hidden. */
export async function loadThread(patientId: string): Promise<ThreadMessage[]> {
  const rows = await prisma.message.findMany({
    where: { patientId, status: "sent" },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toThreadMessage);
}

/** True when the newest patient message has no staff reply after it. */
export function awaitingStaffReply(
  thread: readonly Pick<ThreadMessage, "sender">[],
): boolean {
  for (let i = thread.length - 1; i >= 0; i -= 1) {
    if (thread[i].sender === "staff") return false;
    if (thread[i].sender === "patient") return true;
  }
  return false;
}

/** Patient ids (from the given list) whose latest patient message is unanswered. */
export async function patientsAwaitingReply(patientIds: string[]): Promise<Set<string>> {
  if (patientIds.length === 0) return new Set();
  const rows = await prisma.message.findMany({
    where: { patientId: { in: patientIds }, status: "sent" },
    orderBy: { createdAt: "asc" },
    select: { patientId: true, direction: true, sender: true },
  });
  const byPatient = new Map<string, MessageSender[]>();
  for (const row of rows) {
    const list = byPatient.get(row.patientId) ?? [];
    list.push(senderOf(row));
    byPatient.set(row.patientId, list);
  }
  const waiting = new Set<string>();
  for (const [id, senders] of byPatient) {
    if (awaitingStaffReply(senders.map((sender) => ({ sender })))) waiting.add(id);
  }
  return waiting;
}

function cleanBody(value: unknown): string {
  if (typeof value !== "string") {
    throw new MessageError(400, "invalid_body", "Write a message first.");
  }
  const body = value.replace(/\s+/g, " ").trim();
  if (!body) throw new MessageError(400, "invalid_body", "Write a message first.");
  if (body.length > MESSAGE_MAX_LENGTH) {
    throw new MessageError(400, "too_long", `Keep messages under ${MESSAGE_MAX_LENGTH} characters.`);
  }
  return body;
}

export function findUrgentPhrases(body: string): string[] {
  const haystack = body.toLowerCase().replace(/’/g, "'");
  const phrases = [
    ...findRedFlags(haystack),
    ...URGENT_MESSAGE_PHRASES.filter((phrase) => haystack.includes(phrase)),
  ];
  return [...new Set(phrases)];
}

/**
 * Patient → front desk. Writes the inbound message, then the front-desk bot
 * replies in the thread. A waiting patient whose message sounds urgent is
 * re-flagged for staff the same way "My symptoms have worsened" is.
 */
export async function sendPatientMessage(patientId: string, rawBody: unknown) {
  const body = cleanBody(rawBody);
  const patient = await prisma.patient.findUnique({ where: { id: patientId } });
  if (!patient) throw new MessageError(404, "not_found", "Visit not found.");
  if (!PATIENT_CAN_MESSAGE.includes(patient.status)) {
    throw new MessageError(409, "closed", "Messaging is closed for this visit. Please call or speak with clinic staff.");
  }
  const sentCount = await prisma.message.count({ where: { patientId, direction: "inbound" } });
  if (sentCount >= MAX_PATIENT_MESSAGES) {
    throw new MessageError(429, "limit", "You’ve reached the message limit for this visit. Please speak with staff at the desk.");
  }

  const urgent = PRE_ROOM.includes(patient.status) ? findUrgentPhrases(body) : [];
  const now = new Date();
  const priorThread = await loadThread(patientId);
  const alreadyWaiting = awaitingStaffReply(priorThread);

  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        patientId,
        direction: "inbound",
        channel: "in_app",
        sender: "patient",
        status: "sent",
        sentAt: now,
        createdAt: now,
        body,
      },
    });

    if (urgent.length > 0) {
      const flag = "Patient message sounds urgent";
      await tx.patient.update({
        where: { id: patientId },
        data: { escalate: true, escalateAcknowledgedAt: null, escalateAcknowledgedBy: null },
      });
      await tx.redFlagAcknowledgement.upsert({
        where: { patientId_flag: { patientId, flag } },
        create: { patientId, flag },
        update: { acknowledgedAt: null, acknowledgedBy: null },
      });
    }

    // The bot acknowledges once per unanswered stretch, or right away when urgent.
    if (urgent.length > 0 || !alreadyWaiting) {
      const reply =
        urgent.length > 0
          ? `Thanks for telling us. We’ve alerted the clinical team to check on you right away. If you feel unsafe, tell the front desk now or call 911. ${DISCLAIMER}`
          : `Thanks, ${patient.name.split(" ")[0]}. The front desk has your message and a staff member will reply here shortly. If your symptoms get worse, tell staff right away.`;
      await tx.message.create({
        data: {
          patientId,
          direction: "outbound",
          channel: "in_app",
          sender: "grok",
          status: "sent",
          sentAt: new Date(now.getTime() + 1),
          createdAt: new Date(now.getTime() + 1),
          body: reply,
        },
      });
    }
    return created;
  });

  await appendEvent({
    type: "patient.message_sent",
    actor: "patient",
    patientId,
    idempotencyKey: `patient.message_sent:${message.id}`,
    payload: { message_id: message.id, body, urgent_phrases: urgent, location_id: patient.locationId },
  });
  if (urgent.length > 0) {
    await appendEvent({
      type: "patient.escalated",
      actor: "grok_comp_bot_1",
      patientId,
      idempotencyKey: `patient.escalated:message:${message.id}`,
      payload: { red_flags: ["Patient message sounds urgent"], esi_level: patient.esiLevel, matched: urgent },
    });
  }

  return { message: toThreadMessage(message), urgent: urgent.length > 0 };
}

/** Front desk → patient. Shown on the patient's visit page right away. */
export async function sendStaffReply(patientId: string, rawBody: unknown) {
  const body = cleanBody(rawBody);
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { id: true, locationId: true } });
  if (!patient) throw new MessageError(404, "not_found", "Visit not found.");
  const message = await prisma.message.create({
    data: {
      patientId,
      direction: "outbound",
      channel: "in_app",
      sender: "staff",
      status: "sent",
      sentAt: new Date(),
      body,
    },
  });
  await appendEvent({
    type: "staff.message_sent",
    actor: "staff",
    patientId,
    idempotencyKey: `staff.message_sent:${message.id}:${randomUUID()}`,
    payload: { message_id: message.id, body, location_id: patient.locationId },
  });
  return { message: toThreadMessage(message) };
}
