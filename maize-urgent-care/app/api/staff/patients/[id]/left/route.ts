import { handle, json, readJson } from "@/lib/staff/http";
import { markLeft } from "@/lib/staff/visitFlow";

export const dynamic = "force-dynamic";

export function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    const body = await readJson(req);
    const outcome = await markLeft({ req, patientId: id, body });
    return json({ ...outcome.result, replayed: outcome.replayed });
  });
}
