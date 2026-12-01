import { loadDemoHistory } from "@/lib/staff/demoHistory";
import { handle, json, rejectIfBearer } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

/** Staff-only: adds earlier synthetic visits from today. Repeat calls add nothing. */
export function POST(req: Request) {
  return handle(async () => {
    rejectIfBearer(req);
    return json(await loadDemoHistory());
  });
}
