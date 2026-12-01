import { loadBoard } from "@/lib/staff/board";
import { handle, json } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

export function GET(): Promise<Response> {
  return handle(async () => json(await loadBoard()));
}
