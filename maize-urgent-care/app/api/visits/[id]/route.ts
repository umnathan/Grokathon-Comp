import { StaffError, editDraft, getVisit, rejectIfBot } from "@/lib/staffOps";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    return Response.json(await getVisit(id));
  } catch (error) {
    if (error instanceof StaffError) return Response.json(error.body, { status: error.status });
    throw error;
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    rejectIfBot(req);
    const { id } = await context.params;
    const body = (await req.json()) as { avs_draft?: string; avsDraft?: string };
    return Response.json(await editDraft(id, body.avs_draft ?? body.avsDraft ?? ""));
  } catch (error) {
    if (error instanceof StaffError) return Response.json(error.body, { status: error.status });
    console.error(error);
    return Response.json({ error: "server_error", message: "Could not save the draft." }, { status: 500 });
  }
}
