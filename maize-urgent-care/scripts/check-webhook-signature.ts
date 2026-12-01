import { createHmac } from "node:crypto";

import {
  resolveWebhookSecret,
  webhookSignature,
  type WebhookEnv,
} from "../lib/webhooks";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    console.error(message);
    process.exit(1);
  }
}

const rawBody = JSON.stringify({
  event: "patient.checked_in",
  idempotency_key: "patient.checked_in:pat_syn_alex",
});
const secret = "whsec_test_synthetic";
const unixSeconds = 1_763_000_000;
const header = webhookSignature(rawBody, secret, unixSeconds);
const expectedMac = createHmac("sha256", secret)
  .update(`${unixSeconds}.${rawBody}`)
  .digest("hex");

assert(
  /^t=\d+,v1=[0-9a-f]{64}$/.test(header),
  `signature format mismatch: ${header}`,
);
assert(
  header === `t=${unixSeconds},v1=${expectedMac}`,
  `signature bytes mismatch: ${header}`,
);

const env: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  GROKBOT_TRIAGE_WEBHOOK_SECRET: "triage-only",
  GROKBOT_WEBHOOK_SIGNING_SECRET: "shared",
};

assert(
  resolveWebhookSecret("GROKBOT_TRIAGE_WEBHOOK_URL", env) === "triage-only",
  "per-workflow secret should win",
);
assert(
  resolveWebhookSecret("GROKBOT_DISCHARGE_WEBHOOK_URL", env) === "shared",
  "missing per-workflow secret should fall back to the shared secret",
);

const blankSpecific: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  GROKBOT_SCENARIO_WEBHOOK_SECRET: "   ",
  GROKBOT_WEBHOOK_SIGNING_SECRET: "shared",
};
assert(
  resolveWebhookSecret("GROKBOT_SCENARIO_WEBHOOK_URL", blankSpecific) === "shared",
  "blank per-workflow secret should fall back",
);
assert(
  resolveWebhookSecret("GROKBOT_TRIAGE_WEBHOOK_URL", { NODE_ENV: "test" }) === undefined,
  "no secret should stay unsigned",
);

const derived: WebhookEnv = "GROKBOT_TRIAGE_WEBHOOK_URL";
assert(
  derived.replace(/_URL$/, "_SECRET") === "GROKBOT_TRIAGE_WEBHOOK_SECRET",
  "secret env name should be derived from the URL env name",
);

console.log("webhook signature ok", header);
