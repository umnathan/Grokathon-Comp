/** Live-board ordering from SPEC.md §7. Pure helpers, no database. */
import type { BodyPin } from "@/lib/bodyPin";

export const LIVE_BOARD_STATUSES = [
  "checked_in",
  "triaging",
  "waiting",
  "called",
  "in_progress",
  "escalated",
] as const;

export type LiveBoardStatus = (typeof LIVE_BOARD_STATUSES)[number];

export type QueueGroup =
  | "unacknowledged_red_flag"
  | "acknowledged_red_flag"
  | "standard";

export type RedFlagAckJson = {
  flag: string;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
};

/** One row on `GET /api/staff/board`. `queuePosition` is computed, not stored. */
export type BoardPatient = {
  careFocus: string | null;
  locationId: string;
  locationName?: string;
  queuePosition: number | null;
  queueGroup: QueueGroup;
  id: string;
  visitId: string | null;
  name: string;
  age: number | null;
  checkInCode: string;
  symptoms: string;
  bodyArea: string | null;
  bodyView: string | null;
  bodyPin: BodyPin | null;
  status: string;
  arrivedAt: string;
  esiLevel: number | null;
  esiLevelOriginal: number | null;
  esiLabel: string | null;
  esiSource: string | null;
  triageReason: string | null;
  waitEstimateMin: number | null;
  recommendedRole: string | null;
  statusPageText: string | null;
  escalate: boolean;
  redFlags: string[];
  redFlagAcks: RedFlagAckJson[];
  unacknowledgedRedFlags: string[];
  roomId: string | null;
  roomName: string | null;
  providerId: string | null;
  providerName: string | null;
  awaitingReply?: boolean;
};

export type BoardResponse = {
  generatedAt: string;
  disclaimer: string;
  patients: BoardPatient[];
};

export type StaffEventJson = {
  id: string;
  type: string;
  actor: string;
  occurredAt: string;
  idempotencyKey: string;
  roomId: string | null;
  providerId: string | null;
  taskId: string | null;
  payload: unknown;
};

export type StaffPatientResponse = {
  disclaimer: string;
  patient: BoardPatient;
  events: StaffEventJson[];
  doctorAvailability?: import("./providers").DoctorAvailability | null;
};

export type RankInput = {
  id: string;
  esiLevel: number | null;
  arrivedAt: Date;
  redFlags: string[];
  acks: { flag: string; acknowledgedAt: Date | null }[];
};

const GROUP_ORDER: Record<QueueGroup, number> = {
  unacknowledged_red_flag: 0,
  acknowledged_red_flag: 1,
  standard: 2,
};

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/**
 * Flags still open. A phrase in `redFlags` with no acknowledged row counts,
 * and so does an acknowledgement row whose `acknowledgedAt` is null.
 */
export function unacknowledgedFlags(
  redFlags: string[],
  acks: { flag: string; acknowledgedAt: Date | null }[],
): string[] {
  const acknowledged = new Set(
    acks.filter((ack) => ack.acknowledgedAt != null).map((ack) => ack.flag),
  );
  const seen = new Set<string>();
  const open: string[] = [];

  for (const flag of redFlags) {
    if (seen.has(flag)) continue;
    seen.add(flag);
    if (!acknowledged.has(flag)) open.push(flag);
  }

  for (const ack of acks) {
    if (seen.has(ack.flag)) continue;
    seen.add(ack.flag);
    if (ack.acknowledgedAt == null) open.push(ack.flag);
  }

  return open;
}

export function queueGroup(input: {
  redFlags: string[];
  acks: { flag: string; acknowledgedAt: Date | null }[];
}): QueueGroup {
  if (unacknowledgedFlags(input.redFlags, input.acks).length > 0) {
    return "unacknowledged_red_flag";
  }
  if (input.redFlags.length > 0 || input.acks.length > 0) {
    return "acknowledged_red_flag";
  }
  return "standard";
}

/** SPEC.md §7 board order. ESI null sorts last. Id is the final tie-break. */
export function compareBoardRank(a: RankInput, b: RankInput): number {
  const group =
    GROUP_ORDER[queueGroup(a)] - GROUP_ORDER[queueGroup(b)];
  if (group !== 0) return group;

  const esiA = a.esiLevel ?? Number.POSITIVE_INFINITY;
  const esiB = b.esiLevel ?? Number.POSITIVE_INFINITY;
  if (esiA !== esiB) return esiA - esiB;

  const arrived = a.arrivedAt.getTime() - b.arrivedAt.getTime();
  if (arrived !== 0) return arrived;

  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}
