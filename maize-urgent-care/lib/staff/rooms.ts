import { Prisma, type RoomStatus } from "@prisma/client";

import { isUniqueConstraintError, prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { staffLocationOrCentral } from "@/lib/staff/location";
import {
  ApiError,
  replayStaffHeader,
  requireString,
  runStaffMutation,
  staffIdempotencyKey,
} from "@/lib/staff/http";

export type RoomJson = {
  id: string;
  locationId: string;
  name: string;
  status: RoomStatus;
  downReason: string | null;
  updatedAt: string;
  activePatientId?: string | null;
  activePatient?: {
    id: string;
    name: string;
    status: string;
    esiLevel: number | null;
    providerName: string | null;
    calledAt: string | null;
  } | null;
};

const ROOM_STATUSES = ["available", "occupied", "cleaning", "down"] as const;

/**
 * Staff `PATCH /api/rooms/:id` transitions.
 * `available` → `occupied` is call-next. `occupied` → `cleaning` is discharge,
 * no-show, or mark left. Those are not this route.
 */
const STAFF_ROOM_PATCH: Record<RoomStatus, readonly RoomStatus[]> = {
  available: ["down"],
  occupied: ["down"],
  cleaning: ["down", "available"],
  down: ["available"],
};

function serializeRoom(room: {
  id: string;
  locationId: string;
  name: string;
  status: RoomStatus;
  downReason: string | null;
  updatedAt: Date;
}): RoomJson {
  return {
    id: room.id,
    locationId: room.locationId,
    name: room.name,
    status: room.status,
    downReason: room.downReason,
    updatedAt: room.updatedAt.toISOString(),
  };
}

export async function listRooms(): Promise<{ rooms: RoomJson[] }> {
  const rooms = await prisma.room.findMany({
    include: {
      patients: {
        where: { status: { in: ["called", "in_progress"] } },
        select: {
          id: true, locationId: true, name: true, status: true, esiLevel: true,
          provider: { select: { name: true } },
          events: { where: { type: "patient.called" }, select: { occurredAt: true }, orderBy: { occurredAt: "desc" }, take: 1 },
        },
        orderBy: [{ arrivedAt: "desc" }, { id: "asc" }],
      },
    },
  });
  rooms.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
  );
  return { rooms: rooms.map((room) => {
    const active = room.status === "occupied"
      ? room.patients.find((patient) => patient.locationId === room.locationId) ?? null
      : null;
    return {
      ...serializeRoom(room),
      activePatientId: active?.id ?? null,
      activePatient: active
        ? {
            id: active.id,
            name: active.name,
            status: active.status,
            esiLevel: active.esiLevel,
            providerName: active.provider?.name ?? null,
            calledAt: active.events[0]?.occurredAt.toISOString() ?? null,
          }
        : null,
    };
  }) };
}

export async function createRoom(options: {
  req: Request;
  body: Record<string, unknown>;
}): Promise<{ replayed: boolean; result: RoomJson }> {
  const name = requireString(options.body, "name", "name");
  const location = staffLocationOrCentral(options.body.locationId);
  if (name.length > 80) {
    throw new ApiError(400, "invalid_body", "name must be 80 characters or fewer.");
  }

  const key = staffIdempotencyKey(options.req, options.body, `room.created:${location.id}:${name}`);

  return runStaffMutation(key, async () => {
    try {
      const room = await prisma.room.create({
        data: { name, locationId: location.id, status: "available" },
      });
      return serializeRoom(room);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ApiError(409, "room_name_taken", `A room named ${name} already exists at ${location.name.en}.`);
      }
      throw error;
    }
  });
}

function isRoomStatus(value: string): value is RoomStatus {
  return ROOM_STATUSES.some((status) => status === value);
}

function parseRoomStatus(value: unknown): RoomStatus {
  if (typeof value !== "string" || !isRoomStatus(value)) {
    throw new ApiError(
      400,
      "invalid_body",
      "status must be available, occupied, cleaning, or down.",
    );
  }
  return value;
}

export async function patchRoom(options: {
  req: Request;
  roomId: string;
  body: Record<string, unknown>;
}): Promise<{ replayed: boolean; result: RoomJson }> {
  const replay = await replayStaffHeader<RoomJson>(options.req, options.body);
  if (replay) return replay;

  const next = parseRoomStatus(options.body.status);
  const room = await prisma.room.findUnique({ where: { id: options.roomId } });
  if (!room) {
    throw new ApiError(404, "not_found", `Room ${options.roomId} was not found.`);
  }
  if (room.status === next) {
    throw new ApiError(
      409,
      "illegal_transition",
      `Room is already ${room.status}. A repeat of the current status was not applied.`,
    );
  }
  if (!STAFF_ROOM_PATCH[room.status].includes(next)) {
    throw new ApiError(
      409,
      "illegal_transition",
      roomTransitionMessage(room.status, next),
    );
  }

  const downReason = next === "down" ? requireString(options.body, "downReason", "downReason") : null;
  if (downReason && downReason.length > 200) {
    throw new ApiError(400, "invalid_body", "downReason must be 200 characters or fewer.");
  }

  const fallback =
    next === "down"
      ? `room.down:${room.id}:${room.updatedAt.toISOString()}`
      : `room.available:${room.id}:${room.updatedAt.toISOString()}`;
  const key = staffIdempotencyKey(options.req, options.body, fallback);

  return runStaffMutation(key, async () => {
    const saved = await prisma.room.update({
      where: { id: room.id },
      data: {
        status: next,
        downReason,
      },
    });

    if (next === "down" && downReason) {
      await appendEvent({
        type: "room.down",
        actor: "staff",
        roomId: room.id,
        idempotencyKey: key,
        payload: roomDownPayload(room.name, downReason),
      });
    } else if (next === "available") {
      await appendEvent({
        type: "room.available",
        actor: "staff",
        roomId: room.id,
        idempotencyKey: key,
        payload: { from_status: room.status },
      });
    }

    return serializeRoom(saved);
  });
}

function roomTransitionMessage(from: RoomStatus, to: RoomStatus): string {
  if (from === "available" && to === "occupied") {
    return "Moving a room from available to occupied is call-next, not a room status change.";
  }
  if (from === "occupied" && (to === "cleaning" || to === "available")) {
    return `Moving a room from occupied to ${to} happens when the visit ends, on no-show, or on mark left.`;
  }
  return `Room cannot move from ${from} to ${to}.`;
}

function roomDownPayload(roomName: string, reason: string): Prisma.InputJsonObject {
  return {
    reason,
    issue: `${roomName} is down`,
    why_it_matters: "That room cannot take the next patient until it is available again.",
    recommended_action: "Use another available room for the next patient.",
    expected_benefit: "The queue keeps moving while this room is out.",
  };
}
