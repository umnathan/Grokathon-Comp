import { GrokAuthError, requireGrokBot } from "@/lib/auth";
import { idempotencyKeysDisagree, keyFromRequest } from "@/lib/idempotency";
import { applyScenarioResult, ScenarioError } from "@/lib/scenario";
import { readSignedJson, WebhookSignatureError } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await readSignedJson(req, "GROKBOT_SCENARIO_WEBHOOK_URL");
  } catch (error) {
    if (error instanceof WebhookSignatureError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  try {
    const auth = requireGrokBot(req);
    if (auth.workflow !== "scenario") {
      return Response.json({ error: "x-grokbot must be scenario." }, { status: 400 });
    }
    const headerKey = keyFromRequest(req);
    if (!headerKey) return Response.json({ error: "Idempotency-Key header is required." }, { status: 400 });
    const bodyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : null;
    if (idempotencyKeysDisagree(headerKey, bodyKey)) {
      return Response.json({ error: "Body idempotency_key does not match the Idempotency-Key header." }, { status: 400 });
    }
    return Response.json(await applyScenarioResult(body, headerKey));
  } catch (error) {
    if (error instanceof GrokAuthError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof ScenarioError) return Response.json(error.body, { status: error.status });
    console.error(error);
    return Response.json({ error: "server_error", message: "Scenario callback failed." }, { status: 500 });
  }
}
