import { loadStaffPatient } from "@/lib/staff/board";
import { ApiError, handle, json, readJson, rejectIfBearer } from "@/lib/staff/http";
import { isCareFocus } from "@/lib/careFocus";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/staff/recordEvent";
import { randomUUID } from "node:crypto";

export const dynamic = "force-dynamic";

export function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle(async () => {
    const { id } = await context.params;
    return json(await loadStaffPatient(id));
  });
}

export function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    rejectIfBearer(req);
    const { id } = await context.params;
    const { careFocus } = await readJson(req);
    if (careFocus !== null && !isCareFocus(careFocus)) {
      throw new ApiError(400, "invalid_care_focus", "Choose a demo care focus.");
    }
    await prisma.$transaction(async (tx) => {
      const patient = await tx.patient.findUnique({ where: { id }, select: { careFocus: true, locationId: true } });
      if (!patient) throw new ApiError(404, "not_found", "Visit not found.");
      const updated = await tx.patient.updateMany({
        where: { id, careFocus: patient.careFocus, status: { in: ["checked_in", "triaging", "waiting", "escalated"] } },
        data: { careFocus },
      });
      if (updated.count !== 1) throw new ApiError(409, "visit_changed", "Care focus can only be updated before the patient is called. Refresh the visit and try again.");
      if (patient.careFocus === careFocus) return;
      await recordEvent(tx, {
        type: "patient.care_focus_updated", actor: "staff", patientId: id,
        idempotencyKey: `patient.care_focus_updated:${randomUUID()}`,
        payload: { location_id: patient.locationId, care_focus: careFocus },
      });
    });
    return json({ careFocus });
  });
}
