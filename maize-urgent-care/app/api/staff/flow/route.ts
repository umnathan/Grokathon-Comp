import { computeFlowPlan, recordPlanChanges } from "@/lib/flow";
import { handle, json } from "@/lib/staff/http";
import { parseStaffLocation } from "@/lib/staff/location";

export const dynamic = "force-dynamic";

/** The live flow plan for staff. Logs a `flow.plan_updated` event when a clinic's next call changes. */
export function GET(req: Request) {
  return handle(async () => {
    const location = new URL(req.url).searchParams.get("location");
    const plan = await computeFlowPlan(location ? parseStaffLocation(location).id : undefined);
    await recordPlanChanges(plan);
    return json(plan);
  });
}
