import { handle, json, readJson } from "@/lib/staff/http";
import { ApiError } from "@/lib/staff/http";
import { editAvsDraft, loadVisit } from "@/lib/staff/visits";

export const dynamic = "force-dynamic";

export function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    const visit = await loadVisit(id);
    if (!visit) throw new ApiError(404, "not_found", `Visit ${id} was not found.`);
    return json(visit);
  });
}

export function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    const body = await readJson(req);
    const outcome = await editAvsDraft({ req, visitId: id, body });
    return json({ ...outcome.result, replayed: outcome.replayed });
  });
}
