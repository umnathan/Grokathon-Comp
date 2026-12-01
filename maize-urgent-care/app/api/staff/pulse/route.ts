import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const drafted = await prisma.event.findFirst({
    where: { type: "avs.drafted" },
    orderBy: { occurredAt: "desc" },
  });
  const payload =
    drafted?.payload && typeof drafted.payload === "object" && !Array.isArray(drafted.payload)
      ? (drafted.payload as Record<string, unknown>)
      : {};
  const reason = typeof payload.call_next_reason === "string" ? payload.call_next_reason : null;
  return Response.json({ call_next_recommendation: reason });
}
