export type WebhookEnv =
  | "GROKBOT_TRIAGE_WEBHOOK_URL"
  | "GROKBOT_DISCHARGE_WEBHOOK_URL"
  | "GROKBOT_SCENARIO_WEBHOOK_URL";

export type WebhookPostResult =
  | { delivered: false; reason: "unset" }
  | { delivered: true; status: number };

/**
 * POST a workflow payload to a Grok Bot routine.
 * Outbound webhooks send `Idempotency-Key` and do not send the bearer token
 * (SPEC.md). An unset or empty URL returns `{ delivered: false }` so the
 * caller can run the matching `lib/` fallback.
 *
 * The helper copies `idempotencyKey` onto `idempotency_key` in the JSON body
 * when the body does not already set it, so the header and body agree.
 */
export async function postGrokWebhook(options: {
  env: WebhookEnv;
  idempotencyKey: string;
  body: Record<string, unknown>;
}): Promise<WebhookPostResult> {
  const url = process.env[options.env]?.trim();
  if (!url) {
    return { delivered: false, reason: "unset" };
  }

  const body = { ...options.body };
  if (body.idempotency_key == null) {
    body.idempotency_key = options.idempotencyKey;
  }

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Idempotency-Key": options.idempotencyKey,
    },
    body: JSON.stringify(body),
  });

  return { delivered: true, status: response.status };
}
