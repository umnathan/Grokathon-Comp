import { Actor, Event, Prisma } from "@prisma/client";

import { isUniqueConstraintError, prisma } from "@/lib/db";

export type AppendEventInput = {
  type: string;
  actor: Actor;
  patientId?: string | null;
  roomId?: string | null;
  providerId?: string | null;
  taskId?: string | null;
  /**
   * Stored on `Event.idempotencyKey`. A second call with the same key writes
   * nothing and returns the original row (`replayed: true`), the same rule as
   * `withIdempotency`. SPEC.md: the log is append-only, and a stored key is a no-op.
   *
   * Staff actions that do not send a header still pass a deterministic key, for
   * example `visit.started:${patientId}` or `redflag.acknowledged:${patientId}:${flag}`.
   */
  idempotencyKey: string;
  payload: Prisma.InputJsonValue;
  occurredAt?: Date;
};

/**
 * Append one event. Never updates or deletes.
 * Replay: if `idempotencyKey` already exists, return that event and write nothing.
 */
export async function appendEvent(
  input: AppendEventInput,
): Promise<{ replayed: boolean; event: Event }> {
  const existing = await prisma.event.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return { replayed: true, event: existing };
  }

  try {
    const event = await prisma.event.create({
      data: {
        type: input.type,
        actor: input.actor,
        patientId: input.patientId ?? null,
        roomId: input.roomId ?? null,
        providerId: input.providerId ?? null,
        taskId: input.taskId ?? null,
        idempotencyKey: input.idempotencyKey,
        payload: input.payload,
        occurredAt: input.occurredAt,
      },
    });
    return { replayed: false, event };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const raced = await prisma.event.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (!raced) throw error;
    return { replayed: true, event: raced };
  }
}
