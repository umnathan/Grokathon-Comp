import { type ProviderStatus } from "@prisma/client";
import { isCareFocus, type CareFocus } from "@/lib/careFocus";
import { prisma } from "@/lib/db";
import { type LocationId } from "@/lib/locations";

export async function loadDoctorRoster(locationId?: LocationId) {
  const providers = await prisma.provider.findMany({
    where: { role: "physician", ...(locationId ? { locationId } : {}) },
    select: {
      id: true, name: true, locationId: true, status: true, careFocuses: true, expectedBackAt: true, lateMinutes: true,
      patients: {
        where: { OR: [{ status: { in: ["called", "in_progress", "waiting", "escalated"] } }, { status: "completed", updatedAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } }] },
        select: { id: true, name: true, status: true, esiLevel: true, room: { select: { name: true } } },
      },
    },
    orderBy: [{ locationId: "asc" }, { name: "asc" }],
  });
  return providers.map(({ patients, ...provider }) => {
    const current = patients.find((p) => p.status === "in_progress") ?? patients.find((p) => p.status === "called") ?? null;
    return {
      ...provider,
      careFocuses: provider.careFocuses.filter(isCareFocus),
      expectedBackAt: provider.expectedBackAt?.toISOString() ?? null,
      currentPatient: current
        ? { id: current.id, name: current.name, status: current.status, esiLevel: current.esiLevel, roomName: current.room?.name ?? null }
        : null,
      queued: patients.filter((p) => p.status === "waiting" || p.status === "escalated").length,
      seenToday: patients.filter((p) => p.status === "completed").length,
    };
  });
}

export type DoctorRoster = Awaited<ReturnType<typeof loadDoctorRoster>>;
export type DoctorAvailability = {
  careFocus: CareFocus;
  counts: Partial<Record<ProviderStatus, number>>;
};

export async function getDoctorAvailability(locationId: string, focus: CareFocus): Promise<DoctorAvailability> {
  const doctors = await prisma.provider.groupBy({
    by: ["status"],
    where: { locationId, role: "physician", careFocuses: { has: focus } },
    _count: { _all: true },
  });
  return { careFocus: focus, counts: Object.fromEntries(doctors.map((row) => [row.status, row._count._all])) };
}
