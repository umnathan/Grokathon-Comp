import { prisma } from "@/lib/db";
import { loadPatientStatus } from "@/lib/patientView";

export const dynamic = "force-dynamic";

/** Shared list. Writes nothing. Each item matches `GET /api/patients/:id`. */
export async function GET() {
  const rows = await prisma.patient.findMany({
    orderBy: { arrivedAt: "desc" },
    select: { id: true },
  });
  const patients = [];
  for (const row of rows) {
    const status = await loadPatientStatus(row.id);
    if (status) patients.push(status);
  }
  return Response.json({ patients });
}
