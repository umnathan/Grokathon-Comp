import { ScenarioError, runEstimateDrift } from "@/lib/scenario";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    return Response.json(await runEstimateDrift());
  } catch (error) {
    if (error instanceof ScenarioError) return Response.json(error.body, { status: error.status });
    console.error(error);
    return Response.json({ error: "server_error", message: "Scenario failed." }, { status: 500 });
  }
}
