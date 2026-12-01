import { handle, json, readJson } from "@/lib/staff/http";
import { patchRoom } from "@/lib/staff/rooms";

export const dynamic = "force-dynamic";

export function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    const body = await readJson(req);
    const outcome = await patchRoom({ req, roomId: id, body });
    return json({ ...outcome.result, replayed: outcome.replayed });
  });
}
