import { grokStatus, rescueStalledGrokWork } from "@/lib/grokWatchdog";
import { handle, json } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

export function GET() {
  return handle(async () => {
    await rescueStalledGrokWork();
    return json(await grokStatus());
  });
}
