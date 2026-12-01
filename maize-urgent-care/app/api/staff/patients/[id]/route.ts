import { loadStaffPatient } from "@/lib/staff/board";
import { handle, json } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

export function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    return json(await loadStaffPatient(id));
  });
}
