import { timingSafeEqual } from "node:crypto";

export type GrokWorkflow = "triage" | "discharge" | "scenario";

export class GrokAuthError extends Error {
  readonly status = 401;

  constructor(message: string) {
    super(message);
    this.name = "GrokAuthError";
  }
}

/**
 * SPEC.md bot callback auth. When `GROKBOT_API_TOKEN` is unset, remote
 * callbacks are rejected and the app uses `lib/` fallbacks. When it is set,
 * the request must send `Authorization: Bearer <token>` and `x-grokbot`
 * of `triage`, `discharge`, or `scenario`. A missing or wrong token is 401.
 */
export function requireGrokBot(req: Request): { workflow: GrokWorkflow } {
  const token = process.env.GROKBOT_API_TOKEN?.trim();
  if (!token) {
    throw new GrokAuthError(
      "GROKBOT_API_TOKEN is unset. Remote callbacks are disabled.",
    );
  }

  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || match[1] !== token) {
    throw new GrokAuthError("Missing or wrong bearer token.");
  }

  const workflow = req.headers.get("x-grokbot");
  if (
    workflow !== "triage" &&
    workflow !== "discharge" &&
    workflow !== "scenario"
  ) {
    throw new GrokAuthError(
      "x-grokbot must be triage, discharge, or scenario.",
    );
  }

  return { workflow };
}

/** True when Authorization Bearer matches GROKBOT_API_TOKEN. False if the token is unset. */
export function grokTokenMatches(req: Request): boolean {
  const token = process.env.GROKBOT_API_TOKEN?.trim();
  if (!token) return false;
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return false;
  const presented = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}
