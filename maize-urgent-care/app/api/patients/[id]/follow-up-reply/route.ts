import { DischargeError, receiveFollowUpReply } from "@/lib/discharge";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) return Response.json({ error: "Reply text is required." }, { status: 400 });
  const gettingWorse = body.getting_worse === true || body.gettingWorse === true;
  try {
    const result = await receiveFollowUpReply({ patientId: id, gettingWorse, body: text });
    return Response.json(result);
  } catch (error) {
    if (error instanceof DischargeError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Follow-up reply failed." }, { status: 500 });
  }
}
