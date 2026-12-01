import { parseBodyPin } from "@/lib/bodyPin";
import { patientsAwaitingReply } from "@/lib/messages";
import { Prisma } from "@prisma/client";

import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { isCareFocus } from "@/lib/careFocus";
import { getDoctorAvailability } from "@/lib/staff/providers";
import { findMaizeLocation } from "@/lib/locations";
import {
  type BoardPatient,
  type BoardResponse,
  LIVE_BOARD_STATUSES,
  type RankInput,
  type StaffEventJson,
  type StaffPatientResponse,
  asStringArray,
  compareBoardRank,
  queueGroup,
  unacknowledgedFlags,
} from "@/lib/staff/boardOrder";
import { ApiError } from "@/lib/staff/http";

const boardInclude = {
  redFlagAcks: { orderBy: { createdAt: "asc" } },
  room: true,
  provider: true,
  visit: true,
} satisfies Prisma.PatientInclude;

type BoardRow = Prisma.PatientGetPayload<{ include: typeof boardInclude }>;

function toRankInput(row: BoardRow): RankInput {
  return {
    id: row.id,
    esiLevel: row.esiLevel,
    arrivedAt: row.arrivedAt,
    redFlags: asStringArray(row.redFlags),
    acks: row.redFlagAcks.map((ack) => ({
      flag: ack.flag,
      acknowledgedAt: ack.acknowledgedAt,
    })),
  };
}

export function toBoardPatient(
  row: BoardRow,
  queuePosition: number | null,
): BoardPatient {
  const rank = toRankInput(row);
  const redFlags = rank.redFlags;
  return {
    queuePosition,
    locationId: row.locationId,
    careFocus: row.careFocus,
    locationName: findMaizeLocation(row.locationId)?.name.en,
    queueGroup: queueGroup(rank),
    id: row.id,
    visitId: row.visit?.id ?? null,
    name: row.name,
    age: row.age,
    checkInCode: row.checkInCode,
    symptoms: row.symptoms,
    bodyArea: row.bodyArea,
    bodyView: row.bodyView,
    bodyPin: parseBodyPin(row.bodyPin),
    status: row.status,
    arrivedAt: row.arrivedAt.toISOString(),
    esiLevel: row.esiLevel,
    esiLevelOriginal: row.esiLevelOriginal,
    esiLabel: row.esiLabel,
    esiSource: row.esiSource,
    triageReason: row.triageReason,
    waitEstimateMin: row.waitEstimateMin,
    recommendedRole: row.recommendedRole,
    statusPageText: row.statusPageText,
    escalate: row.escalate,
    redFlags,
    redFlagAcks: row.redFlagAcks.map((ack) => ({
      flag: ack.flag,
      acknowledgedBy: ack.acknowledgedBy,
      acknowledgedAt: ack.acknowledgedAt?.toISOString() ?? null,
    })),
    unacknowledgedRedFlags: unacknowledgedFlags(redFlags, rank.acks),
    roomId: row.roomId,
    roomName: row.room?.name ?? null,
    providerId: row.providerId,
    providerName: row.provider?.name ?? null,
  };
}

export async function loadBoard(): Promise<BoardResponse> {
  const rows = await prisma.patient.findMany({
    where: { status: { in: [...LIVE_BOARD_STATUSES] } },
    include: boardInclude,
  });

  const ordered = [...rows].sort((a, b) =>
    compareBoardRank(toRankInput(a), toRankInput(b)),
  );

  const positions = new Map<string, number>();
  const awaiting = await patientsAwaitingReply(rows.map((row) => row.id));
  return {
    generatedAt: new Date().toISOString(),
    disclaimer: DISCLAIMER,
    patients: ordered.map((row) => {
      const position = (positions.get(row.locationId) ?? 0) + 1;
      positions.set(row.locationId, position);
      return { ...toBoardPatient(row, position), awaitingReply: awaiting.has(row.id) };
    }),
  };
}

export async function loadStaffPatient(id: string): Promise<StaffPatientResponse> {
  const row = await prisma.patient.findUnique({
    where: { id },
    include: {
      ...boardInclude,
      events: { orderBy: { occurredAt: "asc" } },
    },
  });
  if (!row) {
    throw new ApiError(404, "not_found", `Patient ${id} was not found.`);
  }

  const board = await loadBoard();
  const onBoard = board.patients.find((patient) => patient.id === id);
  const { events, ...patientRow } = row;
  const doctorAvailability = ["checked_in", "triaging", "waiting", "escalated"].includes(row.status)
    ? await getDoctorAvailability(row.locationId, isCareFocus(row.careFocus) ? row.careFocus : "general")
    : null;

  return {
    disclaimer: DISCLAIMER,
    patient: onBoard ?? toBoardPatient(patientRow, null),
    doctorAvailability,
    events: events.map(toEventJson),
  };
}

function toEventJson(event: {
  id: string;
  type: string;
  actor: string;
  occurredAt: Date;
  idempotencyKey: string;
  roomId: string | null;
  providerId: string | null;
  taskId: string | null;
  payload: Prisma.JsonValue;
}): StaffEventJson {
  return {
    id: event.id,
    type: event.type,
    actor: event.actor,
    occurredAt: event.occurredAt.toISOString(),
    idempotencyKey: event.idempotencyKey,
    roomId: event.roomId,
    providerId: event.providerId,
    taskId: event.taskId,
    payload: event.payload,
  };
}
