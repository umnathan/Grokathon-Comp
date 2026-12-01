import { prisma } from "@/lib/db";

export async function loadPulse() {
  const event = await prisma.event.findFirst({
    where: { type: { in: ["provider.late", "room.down", "patient.no_show"] } },
    orderBy: { occurredAt: "desc" },
  });
  if (!event) return { active: false as const };

  const payload = asRecord(event.payload);
  if (event.type === "room.down" && event.roomId) {
    const room = await prisma.room.findUnique({ where: { id: event.roomId } });
    if (!room || room.status !== "down") return { active: false as const };
  }

  const task =
    event.type === "provider.late"
      ? await prisma.task.findFirst({
          where: {
            type: "reassign_provider",
            createdAt: { gte: new Date(event.occurredAt.getTime() - 5_000) },
          },
          orderBy: { createdAt: "desc" },
        })
      : null;
  if (task && task.status !== "pending") return { active: false as const };

  return {
    active: true as const,
    eventId: event.id,
    eventType: event.type,
    occurredAt: event.occurredAt.toISOString(),
    issue: text(payload.issue) || task?.title || "",
    whyItMatters: text(payload.why_it_matters) || task?.rationale || "",
    recommendedAction: task?.recommendedAction || text(payload.recommended_action) || "",
    approvalNeeded: Boolean(task?.requiresApproval),
    expectedBenefit: task?.expectedBenefit || text(payload.expected_benefit) || "",
    taskId: task?.id ?? null,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
