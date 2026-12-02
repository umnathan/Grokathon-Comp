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
import { DEFAULT_LOCATION, type LocationId } from "@/lib/locations";
import { CARE_FOCUS, requiredCareFocus, type CareFocus } from "@/lib/careFocus";
import { staffLocationOrCentral } from "@/lib/staff/location";

export type CallNextResult = {
  locationId: LocationId;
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
  const { id: locationId, name } = staffLocationOrCentral(options.body.locationId);
  const replay = await replayStaffHeader<CallNextResult>(options.req, options.body);
  if (replay) {
    if ((replay.result.locationId ?? DEFAULT_LOCATION) !== locationId) {
      throw new ApiError(409, "idempotency_location", "This call was saved for another clinic.");
    }
    return replay;
  }

  const preferredRoomId = typeof options.body.roomId === "string" && options.body.roomId ? options.body.roomId : undefined;
  const pick = (field: string) => (typeof options.body[field] === "string" && options.body[field] ? (options.body[field] as string) : undefined);
  const prefer = { roomId: preferredRoomId, patientId: pick("patientId"), providerId: pick("providerId") };
  const plan = await planCallNext(locationId, prefer);
  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `patient.called:${plan.patientId}`,
  );

  const outcome = await runStaffMutation(key, async () => {
    const again = await planCallNext(locationId, prefer);
    if (
      again.patientId !== plan.patientId ||
      again.careFocus !== plan.careFocus ||
      again.roomId !== plan.roomId ||
      again.providerId !== plan.providerId
    ) {
      throw new ApiError(409, "queue_changed", "The queue changed. Call next was not applied.");
    }

    const statusPageText = `Go to ${again.roomName} at ${name.en}. ${DISCLAIMER}`;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.patient.updateMany({
        where: { id: again.patientId, locationId, careFocus: again.careFocus, status: { in: ["waiting", "escalated"] } },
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
        where: { id: again.roomId, locationId, status: "available" },
        data: { status: "occupied" },
      });
      if (roomClaim.count !== 1) {
        throw new ApiError(409, "no_room_available", "No room is available. Call next was not applied.");
      }

      const providerClaim = await tx.provider.updateMany({
        where: {
          // Care-focus fit was settled when the plan chose this doctor (a planned mismatch is allowed).
          id: again.providerId, locationId, status: "available", role: "physician",
        },
        data: { status: "with_patient" },
      });
      if (providerClaim.count !== 1) {
        throw new ApiError(409, "no_provider_available", "No provider is available. Call next was not applied.");
      }

      await recordEvent(tx, {
        type: "patient.called",
        actor: "staff",
        patientId: again.patientId,
        roomId: again.roomId,
        providerId: again.providerId,
        idempotencyKey: key,
        payload: {
          location_id: locationId,
          care_focus: again.careFocus,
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
      locationId,
      patientId: again.patientId,
      patientName: again.patientName,
      status: "called" as const,
      roomId: again.roomId,
      roomName: again.roomName,
      providerId: again.providerId,
      providerName: again.providerName,
    };
  });
  if ((outcome.result.locationId ?? DEFAULT_LOCATION) !== locationId) {
    throw new ApiError(409, "idempotency_location", "This call was saved for another clinic.");
  }
  return outcome;
}

type Plan = {
  careFocus: CareFocus | null;
  patientId: string;
  patientName: string;
  roomId: string;
  roomName: string;
  providerId: string;
  providerName: string;
};

/**
 * `prefer` lets staff (or the flow optimizer's plan) choose the room, the
 * patient, and the doctor. Safety rules still apply: unacknowledged red
 * flags block, and an ESI 1–2 patient is never skipped for a less urgent one.
 */
async function planCallNext(
  locationId: LocationId,
  prefer: { roomId?: string; patientId?: string; providerId?: string } = {},
): Promise<Plan> {
  const preferredRoomId = prefer.roomId;
  const patients = await prisma.patient.findMany({
    where: { locationId, status: { in: ["waiting", "escalated"] } },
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

  const patient = prefer.patientId ? patients.find((candidate) => candidate.id === prefer.patientId) : patients[callableIndex];
  if (prefer.patientId && !patient) {
    throw new ApiError(409, "patient_not_waiting", "That patient is no longer waiting at this clinic. Call next was not applied.");
  }
  if (patient && openFlags(patient).length > 0) {
    throw new ApiError(409, "red_flags_unacknowledged", RED_FLAG_MESSAGE, { blockingPatientIds: [patient.id] });
  }
  if (patient && patients.some((other) => other.id !== patient.id && (other.esiLevel ?? 9) <= 2 && (other.esiLevel ?? 9) < (patient.esiLevel ?? 9))) {
    throw new ApiError(409, "urgent_patient_waiting", "A more urgent ESI 1–2 patient is waiting. Call next was not applied.");
  }
  if (!patient) {
    throw new ApiError(409, "no_patient_waiting", "No patient is waiting. Call next was not applied.");
  }
  const requiredFocus = requiredCareFocus(patient.careFocus);
  if (!requiredFocus) {
    throw new ApiError(409, "invalid_care_focus", "Review this visit’s demo care focus before calling.");
  }
  const careFocus = patient.careFocus === null ? null : requiredFocus;

  const rooms = await prisma.room.findMany({ where: { locationId, status: "available" } });
  rooms.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const room = preferredRoomId ? rooms.find((candidate) => candidate.id === preferredRoomId) : rooms[0];
  if (preferredRoomId && !room) {
    throw new ApiError(409, "room_not_available", "That room is not free at this clinic. Call next was not applied.");
  }
  if (!room) {
    throw new ApiError(409, "no_room_available", "No room is available. Call next was not applied.");
  }

  const assigned = patient.provider;
  const chosen = prefer.providerId
    ? await prisma.provider.findFirst({
      // The flow plan may pick a doctor outside the patient's care focus when that is faster overall.
      where: { id: prefer.providerId, locationId, status: "available", role: "physician" },
    })
    : null;
  if (prefer.providerId && !chosen) {
    throw new ApiError(409, "provider_not_available", "That doctor is no longer free. Call next was not applied.");
  }
  const provider = chosen ?? (assigned?.locationId === locationId && assigned.role === "physician" &&
    assigned.careFocuses.includes(requiredFocus) && assigned.status === "available"
    ? assigned
    : await prisma.provider.findFirst({
      where: { locationId, status: "available", role: "physician", careFocuses: { has: requiredFocus } },
      orderBy: { name: "asc" },
    }));
  if (!provider) {
    throw new ApiError(
      409,
      "no_provider_available",
      careFocus ? `No available doctor at this clinic matches ${CARE_FOCUS[careFocus].toLowerCase()}. Call next was not applied.` : "No provider is available. Call next was not applied.",
    );
  }

  return {
    careFocus,
    patientId: patient.id,
    patientName: patient.name,
    roomId: room.id,
    roomName: room.name,
    providerId: provider.id,
    providerName: provider.name,
  };
}
