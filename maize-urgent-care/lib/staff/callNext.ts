import { prisma } from "@/lib/db";
import { asStringArray, unacknowledgedFlags } from "@/lib/staff/boardOrder";
import { DISCLAIMER } from "@/lib/copy";
import {
  ApiError,
  rejectIfBearer,
  replayStaffHeader,
  runStaffMutation,
  staffIdempotencyKey,
} from "@/lib/staff/http";
import { recordEvent } from "@/lib/staff/recordEvent";

export type CallNextResult = {
  patientId: string;
  patientName: string;
  status: "called";
  roomId: string;
  roomName: string;
  providerId: string;
  providerName: string;
};

const RED_FLAG_MESSAGE =
  "An unacknowledged red-flag patient ranks above the patient who would be called next. Staff cannot skip past them. Call next was not applied.";

export async function callNext(options: {
  req: Request;
  body: Record<string, unknown>;
}): Promise<{ replayed: boolean; result: CallNextResult }> {
  rejectIfBearer(options.req);
  const replay = await replayStaffHeader<CallNextResult>(options.req, options.body);
  if (replay) return replay;

  const plan = await planCallNext();
  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `patient.called:${plan.patientId}`,
  );

  return runStaffMutation(key, async () => {
    const again = await planCallNext();
    if (
      again.patientId !== plan.patientId ||
      again.roomId !== plan.roomId ||
      again.providerId !== plan.providerId
    ) {
      throw new ApiError(409, "queue_changed", "The queue changed. Call next was not applied.");
    }

    const statusPageText = `Go to ${again.roomName}. ${DISCLAIMER}`;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.patient.updateMany({
        where: { id: again.patientId, status: { in: ["waiting", "escalated"] } },
        data: {
          status: "called",
          roomId: again.roomId,
          providerId: again.providerId,
          statusPageText,
        },
      });
      if (claimed.count !== 1) {
        throw new ApiError(409, "queue_changed", "The queue changed. Call next was not applied.");
      }

      const roomClaim = await tx.room.updateMany({
        where: { id: again.roomId, status: "available" },
        data: { status: "occupied" },
      });
      if (roomClaim.count !== 1) {
        throw new ApiError(409, "no_room_available", "No room is available. Call next was not applied.");
      }

      if (again.providerStatus === "available") {
        const providerClaim = await tx.provider.updateMany({
          where: { id: again.providerId, status: "available" },
          data: { status: "with_patient" },
        });
        if (providerClaim.count !== 1) {
          throw new ApiError(
            409,
            "no_provider_available",
            "No provider is available. Call next was not applied.",
          );
        }
      }

      await recordEvent(tx, {
        type: "patient.called",
        actor: "staff",
        patientId: again.patientId,
        roomId: again.roomId,
        providerId: again.providerId,
        idempotencyKey: key,
        payload: {
          room_id: again.roomId,
          room_name: again.roomName,
          provider_id: again.providerId,
        },
      });
      await recordEvent(tx, {
        type: "room.occupied",
        actor: "staff",
        patientId: again.patientId,
        roomId: again.roomId,
        idempotencyKey: `room.occupied:${again.patientId}`,
        payload: { patient_id: again.patientId },
      });
      await recordEvent(tx, {
        type: "patient.status_page_updated",
        actor: "staff",
        patientId: again.patientId,
        idempotencyKey: `patient.status_page_updated:called:${again.patientId}`,
        payload: { status_page_text: statusPageText },
      });
    });

    return {
      patientId: again.patientId,
      patientName: again.patientName,
      status: "called" as const,
      roomId: again.roomId,
      roomName: again.roomName,
      providerId: again.providerId,
      providerName: again.providerName,
    };
  });
}

type Plan = {
  patientId: string;
  patientName: string;
  roomId: string;
  roomName: string;
  providerId: string;
  providerName: string;
  providerStatus: "available" | "late";
};

async function planCallNext(): Promise<Plan> {
  const patients = await prisma.patient.findMany({
    where: { status: { in: ["waiting", "escalated"] } },
    include: { redFlagAcks: true, provider: true },
  });
  patients.sort((a, b) => {
    const esi = (a.esiLevel ?? Number.POSITIVE_INFINITY) - (b.esiLevel ?? Number.POSITIVE_INFINITY);
    if (esi !== 0) return esi;
    const arrived = a.arrivedAt.getTime() - b.arrivedAt.getTime();
    if (arrived !== 0) return arrived;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  if (patients.length === 0) {
    throw new ApiError(409, "no_patient_waiting", "No patient is waiting. Call next was not applied.");
  }

  const openFlags = (patient: (typeof patients)[number]) =>
    unacknowledgedFlags(
      asStringArray(patient.redFlags),
      patient.redFlagAcks.map((ack) => ({
        flag: ack.flag,
        acknowledgedAt: ack.acknowledgedAt,
      })),
    );

  const callableIndex = patients.findIndex((patient) => openFlags(patient).length === 0);
  const blockingPatientIds =
    callableIndex === -1
      ? patients.map((patient) => patient.id)
      : patients.slice(0, callableIndex).map((patient) => patient.id);
  if (blockingPatientIds.length > 0) {
    throw new ApiError(409, "red_flags_unacknowledged", RED_FLAG_MESSAGE, {
      blockingPatientIds,
    });
  }

  const patient = patients[callableIndex];
  if (!patient) {
    throw new ApiError(409, "no_patient_waiting", "No patient is waiting. Call next was not applied.");
  }

  const rooms = await prisma.room.findMany({ where: { status: "available" } });
  rooms.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const room = rooms[0];
  if (!room) {
    throw new ApiError(409, "no_room_available", "No room is available. Call next was not applied.");
  }

  let provider = patient.provider;
  let providerStatus: "available" | "late" | null = null;
  if (provider && (provider.status === "available" || provider.status === "late")) {
    providerStatus = provider.status;
  } else {
    const available = await prisma.provider.findMany({
      where: { status: "available" },
      orderBy: { name: "asc" },
    });
    provider = available[0] ?? null;
    providerStatus = provider ? "available" : null;
  }
  if (!provider || !providerStatus) {
    throw new ApiError(
      409,
      "no_provider_available",
      "No provider is available. Call next was not applied.",
    );
  }

  return {
    patientId: patient.id,
    patientName: patient.name,
    roomId: room.id,
    roomName: room.name,
    providerId: provider.id,
    providerName: provider.name,
    providerStatus,
  };
}
