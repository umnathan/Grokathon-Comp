import { listEvents } from "@/lib/staffOps";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ events: await listEvents() });
}
