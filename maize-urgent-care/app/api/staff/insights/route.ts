import { handle, json } from "@/lib/staff/http";
import { loadInsights } from "@/lib/staff/insights";
import { parseStaffLocation } from "@/lib/staff/location";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(async () => {
    const location = new URL(req.url).searchParams.get("location");
    return json(await loadInsights(location ? parseStaffLocation(location).id : undefined));
  });
}
