import { handle, json, readOptionalJson } from "@/lib/staff/http";
import { completeVisit } from "@/lib/staff/visitFlow";

export const dynamic = "force-dynamic";

export function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    const body = await readOptionalJson(req);
    const outcome = await completeVisit({ req, patientId: id, body });
    return json({ ...outcome.result, replayed: outcome.replayed });
  });
}
