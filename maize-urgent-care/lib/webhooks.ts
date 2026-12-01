import { createHmac } from "node:crypto";

export type WebhookEnv =
  | "GROKBOT_TRIAGE_WEBHOOK_URL"
  | "GROKBOT_DISCHARGE_WEBHOOK_URL"
  | "GROKBOT_SCENARIO_WEBHOOK_URL";

export type WebhookPostResult =
  | { delivered: false; reason: "unset" }
  | { delivered: true; status: number };

const SHARED_SIGNING_SECRET = "GROKBOT_WEBHOOK_SIGNING_SECRET";

/**
 * Per-workflow secret first (`GROKBOT_*_WEBHOOK_SECRET`, derived by replacing
 * `_URL` with `_SECRET`), then `GROKBOT_WEBHOOK_SIGNING_SECRET`. Empty values
 * count as unset.
 */
export function resolveWebhookSecret(
  env: WebhookEnv,
  source: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const specific = source[env.replace(/_URL$/, "_SECRET")]?.trim();
  if (specific) return specific;
  const shared = source[SHARED_SIGNING_SECRET]?.trim();
  return shared || undefined;
}

/**
 * Stripe-style signature. `rawBody` must be the exact bytes that will be sent.
 * Header value: `t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${rawBody}`>`.
 */
export function webhookSignature(
  rawBody: string,
  secret: string,
  unixSeconds: number,
): string {
  const mac = createHmac("sha256", secret)
    .update(`${unixSeconds}.${rawBody}`)
    .digest("hex");
  return `t=${unixSeconds},v1=${mac}`;
}

/**
 * POST a workflow payload to a Grok Bot routine.
 * Outbound webhooks send `Idempotency-Key` and do not send the bearer token
 * (SPEC.md). When a signing secret is set, the body is serialized once and
 * `x-grokbot-signature` covers those exact bytes. An unset or empty URL
 * returns `{ delivered: false }` so the caller can run the matching `lib/`
 * fallback. A non-2xx status is still returned as `delivered: true` with that
 * status; callers treat that, and a thrown fetch, as not delivered.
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

  const rawBody = JSON.stringify(body);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "Idempotency-Key": options.idempotencyKey,
  };
  const secret = resolveWebhookSecret(options.env);
  if (secret) {
    const unixSeconds = Math.floor(Date.now() / 1000);
    headers["x-grokbot-signature"] = webhookSignature(rawBody, secret, unixSeconds);
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: rawBody,
  });

  return { delivered: true, status: response.status };
}
