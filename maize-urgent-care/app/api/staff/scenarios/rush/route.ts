import { runRushHour } from "@/lib/flowDemo";
import { handle, json, rejectIfBearer } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return handle(async () => {
    rejectIfBearer(req);
    return json(await runRushHour());
  });
}
