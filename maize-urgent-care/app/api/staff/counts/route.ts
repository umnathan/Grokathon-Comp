import { handle, json } from "@/lib/staff/http";
import { staffCounts } from "@/lib/staff/inbox";
import { parseStaffLocation } from "@/lib/staff/location";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(async () => {
    const location = new URL(req.url).searchParams.get("location");
    return json(await staffCounts(location ? parseStaffLocation(location).id : undefined));
  });
}
