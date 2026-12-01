import { Actor, Prisma } from "@prisma/client";

export async function recordEvent(
  db: Prisma.TransactionClient,
  input: {
    type: string;
    actor: Actor;
    patientId?: string | null;
    roomId?: string | null;
    providerId?: string | null;
    taskId?: string | null;
    idempotencyKey: string;
    payload: Prisma.InputJsonValue;
    occurredAt?: Date;
  },
) {
  const existing = await db.event.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing;
  return db.event.create({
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
}
