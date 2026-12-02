import { createHmac, timingSafeEqual } from "node:crypto";

export type WebhookEnv =
  | "GROKBOT_TRIAGE_WEBHOOK_URL"
  | "GROKBOT_DISCHARGE_WEBHOOK_URL"
  | "GROKBOT_SCENARIO_WEBHOOK_URL"
  | "GROKBOT_MESSAGES_WEBHOOK_URL";

export type WebhookPostResult =
  | { delivered: false; reason: "unset" }
  | { delivered: true; status: number };

const SHARED_SIGNING_SECRET = "GROKBOT_WEBHOOK_SIGNING_SECRET";

/** Inbound `t` must be within this many seconds of the server clock. */
export const WEBHOOK_SIGNATURE_MAX_AGE_SECONDS = 5 * 60;

export class WebhookSignatureError extends Error {
  readonly status = 401;

  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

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
 * Verify `x-grokbot-signature` when the header is present.
 * The per-workflow secret wins over the shared secret, same as outbound signing.
 * A missing header is left to bearer auth. A present header must parse as
 * `t=<unix>,v1=<hex>`, match the HMAC of `${t}.${rawBody}`, and have `t`
 * within 5 minutes of now.
 */
export function assertInboundSignature(options: {
  rawBody: string;
  header: string | null;
  env: WebhookEnv;
  nowSeconds?: number;
}): void {
  const header = options.header?.trim();
  if (!header) return;

  const secret = resolveWebhookSecret(options.env);
  if (!secret) {
    throw new WebhookSignatureError("Signed callback could not be verified.");
  }

  const match = /^t=(\d+),v1=([0-9a-f]+)$/i.exec(header);
  if (!match) {
    throw new WebhookSignatureError("x-grokbot-signature is malformed.");
  }

  const timestamp = Number(match[1]);
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(timestamp) ||
    Math.abs(now - timestamp) > WEBHOOK_SIGNATURE_MAX_AGE_SECONDS
  ) {
    throw new WebhookSignatureError(
      "x-grokbot-signature timestamp is outside the 5-minute window.",
    );
  }

  const expected = webhookSignature(options.rawBody, secret, timestamp);
  const expectedV1 = expected.slice(expected.indexOf("v1=") + 3);
  const given = Buffer.from(match[2].toLowerCase());
  const actual = Buffer.from(expectedV1);
  if (given.length !== actual.length || !timingSafeEqual(given, actual)) {
    throw new WebhookSignatureError("x-grokbot-signature does not match.");
  }
}

export async function readSignedJson(
  req: Request,
  env: WebhookEnv,
): Promise<Record<string, unknown>> {
  const rawBody = await req.text();
  assertInboundSignature({
    rawBody,
    header: req.headers.get("x-grokbot-signature"),
    env,
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new SyntaxError("Expected JSON.");
  }
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new SyntaxError("Expected JSON.");
  }
  return parsed as Record<string, unknown>;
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
  signal?: AbortSignal;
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
    signal: options.signal,
  });

  return { delivered: true, status: response.status };
}
