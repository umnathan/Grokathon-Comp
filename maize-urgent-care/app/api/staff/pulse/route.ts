import { getPulse } from "@/lib/scenario";
import { handle, json } from "@/lib/staff/http";
import { parseStaffLocation } from "@/lib/staff/location";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  return handle(async () => {
    const filter = new URL(req.url).searchParams.get("location");
    return json(await getPulse(filter ? parseStaffLocation(filter).id : undefined));
  });
}
