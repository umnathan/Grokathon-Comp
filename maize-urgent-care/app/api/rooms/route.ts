import { handle, json, readJson } from "@/lib/staff/http";
import { createRoom, listRooms } from "@/lib/staff/rooms";

export const dynamic = "force-dynamic";

export function GET(): Promise<Response> {
  return handle(async () => json(await listRooms()));
}

export function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const body = await readJson(req);
    const outcome = await createRoom({ req, body });
    return json({ ...outcome.result, replayed: outcome.replayed });
  });
}
