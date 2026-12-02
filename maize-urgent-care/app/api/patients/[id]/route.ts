import { EsiSource, Prisma } from "@prisma/client";

import { GrokAuthError, requireGrokBot } from "@/lib/auth";
import { DISCLAIMER, esiLabel } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import {
  idempotencyKeysDisagree,
  keyFromRequest,
  withIdempotency,
} from "@/lib/idempotency";
import { rescueStalledGrokWork } from "@/lib/grokWatchdog";
import { loadPatientStatus } from "@/lib/patientView";
import { readSignedJson, WebhookSignatureError } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

class CallbackError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown> = { error: message },
  ) {
    super(message);
    this.name = "CallbackError";
  }
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  await rescueStalledGrokWork();
  const status = await loadPatientStatus(id);
  if (!status) {
    return Response.json({ error: "Patient not found." }, { status: 404 });
  }
  return Response.json(status);
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    requireGrokBot(req);
  } catch (error) {
    if (error instanceof GrokAuthError) {
      return Response.json({ error: error.message }, { status: 401 });
    }
    throw error;
  }

  let body: Record<string, unknown>;
  try {
    body = await readSignedJson(req, "GROKBOT_TRIAGE_WEBHOOK_URL");
  } catch (error) {
    if (error instanceof WebhookSignatureError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }

  const headerKey = keyFromRequest(req);
  if (!headerKey) {
    return Response.json(
      { error: "Idempotency-Key header is required." },
      { status: 400 },
    );
  }
  const bodyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : null;
  if (idempotencyKeysDisagree(headerKey, bodyKey)) {
    return Response.json(
      { error: "idempotency_key does not match the Idempotency-Key header." },
      { status: 400 },
    );
  }

  try {
    const outcome = await withIdempotency(headerKey, "triage", async () => {
      const applied = await applyTriageCallback(id, body, headerKey);
      return applied;
    });
    return Response.json({ ...outcome.result, replayed: outcome.replayed });
  } catch (error) {
    if (error instanceof CallbackError) {
      return Response.json(error.body, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Triage callback failed." }, { status: 500 });
  }
}

async function applyTriageCallback(
  id: string,
  body: Record<string, unknown>,
  headerKey: string,
) {
  if (body.is_diagnosis === true) {
    throw new CallbackError("is_diagnosis must be false.", 400);
  }

  const status = body.status;
  if (status !== "waiting" && status !== "escalated") {
    throw new CallbackError("Triage callback status must be waiting or escalated.", 400);
  }

  const esiLevel = body.esi_level;
  if (typeof esiLevel !== "number" || !Number.isInteger(esiLevel) || esiLevel < 1 || esiLevel > 5) {
    throw new CallbackError("esi_level must be an integer from 1 to 5.", 400);
  }

  const patient = await prisma.patient.findUnique({ where: { id } });
  if (!patient) throw new CallbackError("Patient not found.", 404);
  if (patient.status !== "triaging") {
    throw new CallbackError("Illegal transition.", 409, {
      error: "illegal_transition",
      from: patient.status,
      to: status,
    });
  }

  const redFlags = Array.isArray(body.red_flags)
    ? body.red_flags.filter((flag): flag is string => typeof flag === "string" && flag.trim() !== "")
    : [];
  const escalate = status === "escalated" || body.escalate === true || redFlags.length > 0;
  const label =
    typeof body.esi_label === "string" && body.esi_label.trim()
      ? body.esi_label.trim()
      : esiLabel(esiLevel as 1 | 2 | 3 | 4 | 5);
  const esiSource = parseEsiSource(body.esi_source);
  const triageReason =
    typeof body.triage_reason === "string" && body.triage_reason.trim()
      ? body.triage_reason.trim()
      : `Queue as ESI ${esiLevel}. This is not a diagnosis.`;
  // Optional: Grok's own short explanation of how it decided, shown to staff.
  const reasoning = typeof body.reasoning === "string" && body.reasoning.trim() ? body.reasoning.trim().slice(0, 1200) : null;
  const recommendedRole =
    body.recommended_role === "app" || body.recommended_role === "physician"
      ? body.recommended_role
      : "physician";
  const waitEstimateMin =
    typeof body.wait_estimate_min === "number" && body.wait_estimate_min >= 0
      ? Math.round(body.wait_estimate_min)
      : esiLevel <= 2
        ? 10
        : 25;
  const statusPageText =
    typeof body.status_page_text === "string" && body.status_page_text.trim()
      ? body.status_page_text.trim()
      : `${label}. ${DISCLAIMER}`;

  await prisma.patient.update({
    where: { id },
    data: {
      status,
      esiLevel,
      esiLevelOriginal: patient.esiLevelOriginal ?? esiLevel,
      esiSource,
      esiLabel: label,
      isDiagnosis: false,
      redFlags,
      escalate: status === "escalated" ? true : escalate && redFlags.length > 0,
      triageReason,
      recommendedRole,
      waitEstimateMin,
      statusPageText,
    },
  });

  if (redFlags.length > 0) {
    await prisma.redFlagAcknowledgement.createMany({
      data: redFlags.map((flag) => ({ patientId: id, flag })),
      skipDuplicates: true,
    });
  }

  const payload = {
    esi_level: esiLevel,
    esi_label: label,
    is_diagnosis: false,
    red_flags: redFlags,
    escalate: status === "escalated",
    from_status: "triaging",
    to_status: status,
    ...(reasoning ? { reasoning } : {}),
  } satisfies Prisma.InputJsonObject;

  await appendEvent({
    type: "triage.written",
    actor: "grok_comp_bot_1",
    patientId: id,
    idempotencyKey: headerKey,
    payload,
  });

  if (status === "escalated") {
    await appendEvent({
      type: "patient.escalated",
      actor: "grok_comp_bot_1",
      patientId: id,
      idempotencyKey: `${headerKey}:escalated`,
      payload: { red_flags: redFlags, esi_level: esiLevel },
    });
  }

  await appendEvent({
    type: "patient.status_page_updated",
    actor: "grok_comp_bot_1",
    patientId: id,
    idempotencyKey: `${headerKey}:status-page`,
    payload: { status_page_text: statusPageText },
  });

  return {
    patient_id: id,
    status,
    applied: true,
    replayed: false,
  };
}

function parseEsiSource(value: unknown): EsiSource {
  if (value === "bot" || value === "staff" || value === "fallback") return value;
  return "bot";
}
