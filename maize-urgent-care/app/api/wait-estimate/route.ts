import { liveWaitEstimate } from "@/lib/patientView";

export const dynamic = "force-dynamic";

export async function GET() {
  const estimate = await liveWaitEstimate();
  return Response.json(estimate);
}
