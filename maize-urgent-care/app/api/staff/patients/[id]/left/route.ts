import { StaffError, rejectIfBot, markLeft } from "@/lib/staffOps";

export const dynamic = "force-dynamic";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    rejectIfBot(req);
    const { id } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;
    const result = await markLeft(id, String(body.leftReason ?? body.left_reason ?? "walked_out"));
    return Response.json(result);
  } catch (error) {
    if (error instanceof StaffError) return Response.json(error.body, { status: error.status });
    console.error(error);
    return Response.json({ error: "server_error", message: "Staff action failed." }, { status: 500 });
  }
}
