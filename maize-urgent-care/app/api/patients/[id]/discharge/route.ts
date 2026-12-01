import { GrokAuthError, requireGrokBot } from "@/lib/auth";
import { applyFollowUpReply, dischargeHttpBody, runDischargeCallback } from "@/lib/discharge";
import { idempotencyKeysDisagree, keyFromRequest } from "@/lib/idempotency";
import { ApiError, handle, json } from "@/lib/staff/http";
import { readSignedJson, WebhookSignatureError } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

export function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    try {
      const auth = requireGrokBot(req);
      if (auth.workflow !== "discharge") {
        throw new ApiError(401, "unauthorized", "x-grokbot must be discharge.");
      }
    } catch (error) {
      if (error instanceof GrokAuthError) {
        throw new ApiError(401, "unauthorized", error.message);
      }
      throw error;
    }

    const { id } = await context.params;
    let body: Record<string, unknown>;
    try {
      body = await readSignedJson(req, "GROKBOT_DISCHARGE_WEBHOOK_URL");
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        throw new ApiError(error.status, "unauthorized", error.message);
      }
      throw new ApiError(400, "invalid_body", "Expected JSON.");
    }
    const headerKey = keyFromRequest(req);
    if (!headerKey) {
      throw new ApiError(400, "invalid_body", "Idempotency-Key header is required.");
    }
    const bodyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : null;
    if (idempotencyKeysDisagree(headerKey, bodyKey)) {
      throw new ApiError(
        400,
        "idempotency_key_mismatch",
        "idempotency_key does not match the Idempotency-Key header.",
      );
    }

    if (body.event === "followup.reply" || typeof body.getting_worse === "boolean") {
      const reply = typeof body.body === "string" ? body.body : "";
      const result = await applyFollowUpReply({
        patientId: id,
        gettingWorse: body.getting_worse === true,
        body: reply,
        idempotencyKey: headerKey,
      });
      return json(result);
    }

    const result = await runDischargeCallback({
      patientId: id,
      idempotencyKey: headerKey,
      body,
    });
    return json(dischargeHttpBody(result));
  });
}
