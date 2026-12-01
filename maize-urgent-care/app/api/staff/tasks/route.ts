import { listTasks } from "@/lib/staff/inbox";
import { ApiError, handle, json } from "@/lib/staff/http";
import { parseStaffLocation } from "@/lib/staff/location";

export const dynamic = "force-dynamic";

const STATUSES = ["pending", "approved", "rejected", "cancelled", "all"] as const;

export function GET(req: Request) {
  return handle(async () => {
    const params = new URL(req.url).searchParams;
    const status = params.get("status") ?? "pending";
    if (!STATUSES.includes(status as (typeof STATUSES)[number])) {
      throw new ApiError(400, "invalid_status", "Choose pending, approved, rejected, cancelled, or all.");
    }
    const location = params.get("location");
    return json({ tasks: await listTasks(status as (typeof STATUSES)[number], location ? parseStaffLocation(location).id : undefined) });
  });
}
