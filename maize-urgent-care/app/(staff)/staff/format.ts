import type { QueueGroup } from "@/lib/staff/boardOrder";

const STATUS_LABELS: Record<string, string> = {
  checked_in: "Checked in",
  triaging: "Triaging",
  waiting: "Waiting",
  called: "Called",
  in_progress: "In progress",
  completed: "Completed",
  escalated: "Escalated",
  left: "Left",
  available: "Available",
  occupied: "Occupied",
  cleaning: "Cleaning",
  down: "Down",
  with_patient: "With patient",
  late: "Late",
  off: "Off duty",
};

export const GROUP_LABEL: Record<QueueGroup, string> = {
  unacknowledged_red_flag: "Unacknowledged red flags",
  acknowledged_red_flag: "Acknowledged red flags",
  standard: "Rest of the queue",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

const whenFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Detroit",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const clockFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Detroit",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

export function formatWhen(iso: string): string {
  return whenFormat.format(new Date(iso));
}

export function formatClock(iso: string): string {
  return clockFormat.format(new Date(iso));
}

export function formatElapsed(start: string, now: number): string {
  const elapsed = now - Date.parse(start);
  if (!Number.isFinite(elapsed)) return "—";
  const minutes = Math.max(0, Math.floor(elapsed / 60_000));
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (value != null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}
