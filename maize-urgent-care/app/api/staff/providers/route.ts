import { handle, json } from "@/lib/staff/http";
import { parseStaffLocation } from "@/lib/staff/location";
import { loadDoctorRoster } from "@/lib/staff/providers";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(async () => {
    const location = new URL(req.url).searchParams.get("location");
    const doctors = await loadDoctorRoster(location === null ? undefined : parseStaffLocation(location).id);
    return json({ doctors });
  });
}
