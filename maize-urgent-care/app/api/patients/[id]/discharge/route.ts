import { GrokAuthError, requireGrokBot } from "@/lib/auth";
import {
  applyFollowUpReply,
  applyVisitCompleted,
  DischargeError,
  parseVisitCompleted,
  type DischargeTaskInput,
} from "@/lib/discharge";
import { idempotencyKeysDisagree, keyFromRequest } from "@/lib/idempotency";
import { readSignedJson, WebhookSignatureError } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

function asTasks(value: unknown): DischargeTaskInput[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value as DischargeTaskInput[];
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = await readSignedJson(req, "GROKBOT_DISCHARGE_WEBHOOK_URL");
  } catch (error) {
    if (error instanceof WebhookSignatureError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }

  try {
    const auth = requireGrokBot(req);
    if (auth.workflow !== "discharge") {
      return Response.json({ error: "x-grokbot must be discharge." }, { status: 400 });
    }
    const headerKey = keyFromRequest(req);
    if (!headerKey) {
      return Response.json({ error: "Idempotency-Key header is required." }, { status: 400 });
    }
    const bodyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : null;
    if (idempotencyKeysDisagree(headerKey, bodyKey)) {
      return Response.json(
        { error: "Body idempotency_key does not match the Idempotency-Key header." },
        { status: 400 },
      );
    }

    if (body.event === "followup.reply") {
      const gettingWorse = body.getting_worse === true;
      const reply =
        typeof body.reply_body === "string"
          ? body.reply_body
          : typeof body.body === "string"
            ? body.body
            : "";
      const result = await applyFollowUpReply({
        patientId: id,
        idempotencyKey: headerKey,
        gettingWorse,
        body: reply,
        messageId: typeof body.message_id === "string" ? body.message_id : null,
        statusPageText: typeof body.status_page_text === "string" ? body.status_page_text : null,
        tasks: asTasks(body.tasks),
        actor: "grok_comp_bot_2",
      });
      return Response.json(result);
    }

    const result = await applyVisitCompleted(id, headerKey, parseVisitCompleted(body), "grok_comp_bot_2");
    return Response.json(result);
  } catch (error) {
    if (error instanceof GrokAuthError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof DischargeError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Discharge callback failed." }, { status: 500 });
  }
}
