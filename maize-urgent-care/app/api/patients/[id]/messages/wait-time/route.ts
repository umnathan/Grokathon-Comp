import { grokTokenMatches } from "@/lib/auth";
import { sendWaitReply, WAIT_REPLY_EVENT, waitReplyKey } from "@/lib/messages";
import { ApiError, handle, json } from "@/lib/staff/http";
import { readSignedJson, WebhookSignatureError } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

export function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    if (!grokTokenMatches(req) || req.headers.get("x-grokbot") !== "messages") {
      throw new ApiError(401, "unauthorized", "A messaging bot token is required.");
    }
    let body: Record<string, unknown>;
    try {
      body = await readSignedJson(req, "GROKBOT_MESSAGES_WEBHOOK_URL");
    } catch (error) {
      if (error instanceof WebhookSignatureError) {
        throw new ApiError(401, "unauthorized", error.message);
      }
      throw new ApiError(400, "invalid_body", "Expected JSON.");
    }
    const messageId = body.message_id;
    if (body.event !== WAIT_REPLY_EVENT || typeof messageId !== "string" || !messageId) {
      throw new ApiError(400, "invalid_body", "A wait-time request and message ID are required.");
    }
    const key = waitReplyKey(messageId);
    if (req.headers.get("Idempotency-Key") !== key || (body.idempotency_key != null && body.idempotency_key !== key)) {
      throw new ApiError(400, "invalid_key", "Use the idempotency key from the wait-time request.");
    }
    const { id } = await context.params;
    const reply = await sendWaitReply(id, messageId, "grok");
    if (!reply) throw new ApiError(404, "not_found", "Open wait-time request not found.");
    return json({ reply });
  });
}
