import { callNext } from "@/lib/staff/callNext";
import { handle, json, readOptionalJson } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

export function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const body = await readOptionalJson(req);
    const outcome = await callNext({ req, body });
    return json({ ...outcome.result, replayed: outcome.replayed });
  });
}
