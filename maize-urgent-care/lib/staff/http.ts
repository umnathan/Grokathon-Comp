import { prisma } from "@/lib/db";
import { idempotencyKeysDisagree, keyFromRequest, withIdempotency } from "@/lib/idempotency";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return json(
      { error: error.code, message: error.message, ...error.extra },
      error.status,
    );
  }
  console.error(error);
  return json(
    { error: "internal_error", message: "Something went wrong." },
    500,
  );
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    return errorResponse(error);
  }
}

/** Staff routes that Grok must not call: call-next, approve, and reject. */
export function rejectIfBearer(req: Request): void {
  const header = req.headers.get("authorization") ?? "";
  if (/^Bearer\s+\S+/i.test(header)) {
    throw new ApiError(403, "bot_not_allowed", "A bearer token cannot call this staff route.");
  }
}

export async function readOptionalJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "invalid_body", "Request body must be JSON.");
  }
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "invalid_body", "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    throw new ApiError(400, "invalid_body", "Request body must be JSON.");
  }
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "invalid_body", "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function requireString(
  body: Record<string, unknown>,
  field: string,
  label = field,
): string {
  const value = body[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new ApiError(400, "invalid_body", `${label} is required.`);
  }
  return value.trim();
}

/**
 * Header wins. Staff routes pass a deterministic fallback when the header
 * is absent. A body `idempotency_key` that disagrees is 400 (SPEC.md).
 */
export function staffIdempotencyKey(
  req: Request,
  body: Record<string, unknown>,
  fallback: string,
): string {
  const key = keyFromRequest(req, fallback);
  if (!key) {
    throw new ApiError(400, "invalid_body", "Idempotency key is missing.");
  }
  const bodyKey = body.idempotency_key;
  if (bodyKey != null && typeof bodyKey !== "string") {
    throw new ApiError(400, "invalid_body", "idempotency_key must be a string.");
  }
  if (idempotencyKeysDisagree(key, typeof bodyKey === "string" ? bodyKey : null)) {
    throw new ApiError(
      400,
      "idempotency_key_mismatch",
      "idempotency_key does not match the Idempotency-Key header.",
    );
  }
  return key;
}

type StoredEnvelope<T> = { scope?: string; result?: T };

/** Replay a stored staff result before repeating a status check. */
export async function storedStaffResult<T>(key: string): Promise<T | null> {
  const row = await prisma.idempotencyRecord.findUnique({ where: { key } });
  if (!row) return null;
  const envelope = row.responseBody as StoredEnvelope<T>;
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw new ApiError(409, "idempotency_scope", `Idempotency key ${key} is not a staff result.`);
  }
  if (envelope.scope !== "staff" || envelope.result == null) {
    throw new ApiError(
      409,
      "idempotency_scope",
      `Idempotency key ${key} was already stored for scope ${envelope.scope ?? "unknown"}.`,
    );
  }
  return envelope.result;
}

/**
 * A stored `Idempotency-Key` is returned before any status check.
 * SPEC.md: a repeat with a stored key is the stored response, not a 409.
 */
export async function replayStaffHeader<T>(
  req: Request,
  body: Record<string, unknown>,
): Promise<{ replayed: true; result: T } | null> {
  const header = req.headers.get("Idempotency-Key")?.trim();
  if (!header) return null;
  staffIdempotencyKey(req, body, header);
  const stored = await storedStaffResult<T>(header);
  if (!stored) return null;
  return { replayed: true, result: stored };
}

export async function runStaffMutation<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<{ replayed: boolean; result: T }> {
  try {
    return await withIdempotency(key, "staff", fn);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.message.startsWith("Idempotency key ")) {
      throw new ApiError(409, "idempotency_scope", error.message);
    }
    throw error;
  }
}
