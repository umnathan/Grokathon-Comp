import { GrokAuthError, requireGrokBot } from "@/lib/auth";
import { dischargeHttpBody, runDischargeCallback } from "@/lib/discharge";
import { idempotencyKeysDisagree, keyFromRequest } from "@/lib/idempotency";
import { ApiError, handle, json, readJson } from "@/lib/staff/http";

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
    const body = await readJson(req);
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

    const result = await runDischargeCallback({
      patientId: id,
      idempotencyKey: headerKey,
      body,
    });
    return json(dischargeHttpBody(result));
  });
}
