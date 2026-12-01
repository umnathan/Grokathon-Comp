import { type ProviderStatus } from "@prisma/client";
import { isCareFocus, type CareFocus } from "@/lib/careFocus";
import { prisma } from "@/lib/db";
import { type LocationId } from "@/lib/locations";

export async function loadDoctorRoster(locationId?: LocationId) {
  const providers = await prisma.provider.findMany({
    where: { role: "physician", ...(locationId ? { locationId } : {}) },
    select: { id: true, name: true, locationId: true, status: true, careFocuses: true, expectedBackAt: true },
    orderBy: [{ locationId: "asc" }, { name: "asc" }],
  });
  return providers.map((provider) => ({
    ...provider,
    careFocuses: provider.careFocuses.filter(isCareFocus),
    expectedBackAt: provider.expectedBackAt?.toISOString() ?? null,
  }));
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
