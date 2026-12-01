import { Prisma } from "@prisma/client";

import { isUniqueConstraintError, prisma } from "@/lib/db";

type StoredEnvelope<T> = {
  scope: string;
  result: T;
};

/**
 * Read the `Idempotency-Key` header. SPEC.md: the header is authoritative.
 * Staff routes that do not receive a header pass a deterministic fallback such
 * as `visit.started:${patientId}` or `redflag.acknowledged:${patientId}:${flag}`.
 * Returns null when both the header and the fallback are missing.
 */
export function keyFromRequest(req: Request, fallback?: string): string | null {
  const header = req.headers.get("Idempotency-Key")?.trim();
  if (header) return header;
  const trimmed = fallback?.trim();
  if (trimmed) return trimmed;
  return null;
}

/**
 * SPEC.md: if the body `idempotency_key` disagrees with the header, the
 * request is a 400. Missing body key is not a disagreement.
 */
export function idempotencyKeysDisagree(
  headerKey: string,
  bodyKey: string | undefined | null,
): boolean {
  if (bodyKey == null || bodyKey === "") return false;
  return bodyKey !== headerKey;
}

/**
 * Run `fn` once per key. The key is stored as `IdempotencyRecord.key` (SPEC.md).
 * `scope` is stored inside `responseBody` so the same key cannot be replayed
 * from another scope. A duplicate key does not call `fn` again and returns
 * `{ replayed: true, result }` from the stored body.
 *
 * `result` must be JSON-serializable. Staff callers pass keys like
 * `visit.started:${patientId}` with scope `"staff"`.
 */
export async function withIdempotency<T>(
  key: string,
  scope: string,
  fn: () => Promise<T>,
): Promise<{ replayed: boolean; result: T }> {
  const existing = await readEnvelope<T>(key);
  if (existing) {
    assertScope(key, scope, existing.scope);
    return { replayed: true, result: existing.result };
  }

  const result = await fn();
  try {
    await prisma.idempotencyRecord.create({
      data: {
        key,
        responseStatus: 200,
        responseBody: { scope, result } as Prisma.InputJsonValue,
      },
    });
    return { replayed: false, result };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const raced = await readEnvelope<T>(key);
    if (!raced) throw error;
    assertScope(key, scope, raced.scope);
    return { replayed: true, result: raced.result };
  }
}

async function readEnvelope<T>(key: string): Promise<StoredEnvelope<T> | null> {
  const row = await prisma.idempotencyRecord.findUnique({ where: { key } });
  if (!row) return null;
  return row.responseBody as StoredEnvelope<T>;
}

function assertScope(key: string, expected: string, actual: string): void {
  if (actual !== expected) {
    throw new Error(
      `Idempotency key ${key} was already stored for scope ${actual}.`,
    );
  }
}
