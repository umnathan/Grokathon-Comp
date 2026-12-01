import { esiLabel } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { ApiError, replayStaffHeader, runStaffMutation, staffIdempotencyKey } from "@/lib/staff/http";

export type OverrideEsiResult = {
  patientId: string;
  original: number | null;
  esiLevel: 1 | 2 | 3 | 4 | 5;
  esiLabel: string;
  esiSource: "staff";
};

const ESI_LEVELS = [1, 2, 3, 4, 5] as const;
type EsiLevel = (typeof ESI_LEVELS)[number];

function isEsiLevel(value: number): value is EsiLevel {
  return ESI_LEVELS.some((level) => level === value);
}

function parseEsiLevel(value: unknown): EsiLevel {
  if (typeof value !== "number" || !isEsiLevel(value)) {
    throw new ApiError(400, "invalid_body", "esiLevel must be an integer from 1 to 5.");
  }
  return value;
}

/**
 * Staff ESI override. `esiLevelOriginal` is never written here.
 * The idempotency key includes the level being replaced and the level saved,
 * so a later override to a different level is a new action.
 */
export async function overrideEsi(options: {
  req: Request;
  patientId: string;
  body: Record<string, unknown>;
}): Promise<{ replayed: boolean; result: OverrideEsiResult }> {
  const replay = await replayStaffHeader<OverrideEsiResult>(options.req, options.body);
  if (replay) return replay;

  const esiLevel = parseEsiLevel(options.body.esiLevel);
  const patient = await prisma.patient.findUnique({
    where: { id: options.patientId },
  });
  if (!patient) {
    throw new ApiError(404, "not_found", `Patient ${options.patientId} was not found.`);
  }
  if (patient.esiLevel === esiLevel) {
    throw new ApiError(
      409,
      "esi_unchanged",
      `ESI is already ${esiLevel}. Override was not applied.`,
    );
  }

  const currentKey = patient.esiLevel == null ? "null" : String(patient.esiLevel);
  const key = staffIdempotencyKey(
    options.req,
    options.body,
    `esi.overridden:${options.patientId}:${currentKey}:${esiLevel}`,
  );

  return runStaffMutation(key, async () => {
    const label = esiLabel(esiLevel);
    const saved = await prisma.patient.update({
      where: { id: options.patientId },
      data: {
        esiLevel,
        esiLabel: label,
        esiSource: "staff",
      },
    });

    await appendEvent({
      type: "esi.overridden",
      actor: "staff",
      patientId: options.patientId,
      idempotencyKey: key,
      payload: {
        original: saved.esiLevelOriginal,
        new: esiLevel,
      },
    });

    return {
      patientId: saved.id,
      original: saved.esiLevelOriginal,
      esiLevel,
      esiLabel: label,
      esiSource: "staff",
    };
  });
}
