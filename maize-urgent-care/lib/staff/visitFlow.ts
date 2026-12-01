import { LeftReason } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { deliverDischarge } from "@/lib/discharge";
import { prisma } from "@/lib/db";
import {
  ApiError,
  replayStaffHeader,
  runStaffMutation,
  staffIdempotencyKey,
} from "@/lib/staff/http";
import { recordEvent } from "@/lib/staff/recordEvent";

const CAN_LEAVE: ReadonlySet<string> = new Set([
  "checked_in",
  "triaging",
  "waiting",
  "called",
  "escalated",
  "in_progress",
]);

const LEFT_REASONS: LeftReason[] = ["walked_out", "no_show", "cancelled", "other"];

export async function startVisit(options: {
  req: Request;
  patientId: string;
  body: Record<string, unknown>;
}) {
  const replay = await replayStaffHeader<{
    patientId: string;
    status: "in_progress";
    roomName: string | null;
  }>(options.req, options.body);
  if (replay) return replay;

  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `visit.started:${options.patientId}`,
  );
  return runStaffMutation(key, async () => {
    const patient = await prisma.patient.findUnique({
      where: { id: options.patientId },
      include: { room: true },
    });
    if (!patient) {
      throw new ApiError(404, "not_found", `Patient ${options.patientId} was not found.`);
    }
    if (patient.status !== "called") {
      throw new ApiError(
        409,
        "illegal_transition",
        `Start runs only from called. This visit is ${patient.status}.`,
      );
    }
    const roomName = patient.room?.name ?? null;
    const statusPageText = roomName
      ? `A clinician is with you in ${roomName}. ${DISCLAIMER}`
      : `A clinician is with you. ${DISCLAIMER}`;
    await prisma.$transaction(async (tx) => {
      await tx.patient.update({
        where: { id: patient.id },
        data: { status: "in_progress", statusPageText },
      });
      await recordEvent(tx, {
        type: "visit.started",
        actor: "staff",
        patientId: patient.id,
        roomId: patient.roomId,
        idempotencyKey: key,
        payload: { room_name: roomName ?? "" },
      });
      await recordEvent(tx, {
        type: "patient.status_page_updated",
        actor: "staff",
        patientId: patient.id,
        idempotencyKey: `patient.status_page_updated:started:${patient.id}`,
        payload: { status_page_text: statusPageText },
      });
    });
    return { patientId: patient.id, status: "in_progress" as const, roomName };
  });
}

export async function completeVisit(options: {
  req: Request;
  patientId: string;
  body: Record<string, unknown>;
}) {
  const replay = await replayStaffHeader<CompleteResult>(options.req, options.body);
  if (replay) return replay;

  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `visit.completed:${options.patientId}`,
  );
  return runStaffMutation(key, async () => {
    const patient = await prisma.patient.findUnique({
      where: { id: options.patientId },
      include: { provider: true, visit: true },
    });
    if (!patient || !patient.visit) {
      throw new ApiError(404, "not_found", `Patient ${options.patientId} was not found.`);
    }
    if (patient.status === "in_progress") {
      await prisma.$transaction(async (tx) => {
        await tx.patient.update({
          where: { id: patient.id },
          data: { status: "completed" },
        });
        await tx.visit.update({
          where: { patientId: patient.id },
          data: { completedAt: new Date() },
        });
        await recordEvent(tx, {
          type: "visit.completed",
          actor: "staff",
          patientId: patient.id,
          roomId: patient.roomId,
          providerId: patient.providerId,
          idempotencyKey: key,
          payload: { room_id: patient.roomId },
        });
        if (patient.provider?.status === "with_patient" && patient.providerId) {
          await tx.provider.update({
            where: { id: patient.providerId },
            data: { status: "available" },
          });
          await recordEvent(tx, {
            type: "provider.available",
            actor: "system",
            patientId: patient.id,
            providerId: patient.providerId,
            idempotencyKey: `provider.available:visit.completed:${patient.id}`,
            payload: { from_status: "with_patient" },
          });
        }
      });
    } else if (patient.status !== "completed") {
      throw new ApiError(
        409,
        "illegal_transition",
        `Complete runs only from in_progress. This visit is ${patient.status}.`,
      );
    }

    const discharge = await deliverDischarge(patient.id);
    return {
      patientId: patient.id,
      status: "completed" as const,
      discharge,
    };
  });
}

type CompleteResult = {
  patientId: string;
  status: "completed";
  discharge: Awaited<ReturnType<typeof deliverDischarge>>;
};

export async function markLeft(options: {
  req: Request;
  patientId: string;
  body: Record<string, unknown>;
}) {
  const replay = await replayStaffHeader<LeftResult>(options.req, options.body);
  if (replay) return replay;

  const leftReason = parseLeftReason(options.body.leftReason);
  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `patient.left:${options.patientId}`,
  );
  return runStaffMutation(key, async () => {
    const patient = await prisma.patient.findUnique({
      where: { id: options.patientId },
      include: { room: true, provider: true },
    });
    if (!patient) {
      throw new ApiError(404, "not_found", `Patient ${options.patientId} was not found.`);
    }
    if (patient.status === "left") {
      return {
        patientId: patient.id,
        status: "left" as const,
        leftReason: patient.leftReason ?? leftReason,
      };
    }
    if (!CAN_LEAVE.has(patient.status)) {
      throw new ApiError(
        409,
        "illegal_transition",
        `This visit cannot be marked left from ${patient.status}.`,
      );
    }

    const statusPageText = `You left the clinic. ${DISCLAIMER}`;
    await prisma.$transaction(async (tx) => {
      await tx.patient.update({
        where: { id: patient.id },
        data: { status: "left", leftReason, roomId: null, statusPageText },
      });
      await recordEvent(tx, {
        type: "patient.left",
        actor: "staff",
        patientId: patient.id,
        roomId: patient.roomId,
        idempotencyKey: key,
        payload: { left_reason: leftReason },
      });
      if (leftReason === "no_show") {
        await recordEvent(tx, {
          type: "patient.no_show",
          actor: "staff",
          patientId: patient.id,
          idempotencyKey: `patient.no_show:${patient.id}`,
          payload: {
            left_reason: "no_show",
            patient_id: patient.id,
            issue: `${patient.name} did not stay for the visit`,
            why_it_matters: "The room was held, and the next patient is still waiting.",
            recommended_action: "Call the next waiting patient into the free room.",
            expected_benefit: "The room is free for the next patient.",
          },
        });
      }
      if (patient.room && patient.room.status === "occupied") {
        await tx.room.update({ where: { id: patient.room.id }, data: { status: "cleaning" } });
        await recordEvent(tx, {
          type: "room.cleaning",
          actor: "staff",
          patientId: patient.id,
          roomId: patient.room.id,
          idempotencyKey: `room.cleaning:left:${patient.id}`,
          payload: { patient_id: patient.id },
        });
        await tx.room.update({ where: { id: patient.room.id }, data: { status: "available" } });
        await recordEvent(tx, {
          type: "room.available",
          actor: "staff",
          patientId: patient.id,
          roomId: patient.room.id,
          idempotencyKey: `room.available:left:${patient.id}`,
          payload: { from_status: "cleaning" },
        });
      }
      if (patient.provider?.status === "with_patient" && patient.providerId) {
        await tx.provider.update({
          where: { id: patient.providerId },
          data: { status: "available" },
        });
        await recordEvent(tx, {
          type: "provider.available",
          actor: "system",
          patientId: patient.id,
          providerId: patient.providerId,
          idempotencyKey: `provider.available:left:${patient.id}`,
          payload: { from_status: "with_patient" },
        });
      }
      await recordEvent(tx, {
        type: "patient.status_page_updated",
        actor: "staff",
        patientId: patient.id,
        idempotencyKey: `patient.status_page_updated:left:${patient.id}`,
        payload: { status_page_text: statusPageText },
      });
    });

    return { patientId: patient.id, status: "left" as const, leftReason };
  });
}

type LeftResult = {
  patientId: string;
  status: "left";
  leftReason: LeftReason;
};

function parseLeftReason(value: unknown): LeftReason {
  if (typeof value === "string" && LEFT_REASONS.some((reason) => reason === value)) {
    return value as LeftReason;
  }
  throw new ApiError(
    400,
    "invalid_body",
    "leftReason must be walked_out, no_show, cancelled, or other.",
  );
}
