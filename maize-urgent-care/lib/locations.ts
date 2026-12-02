export const DEFAULT_LOCATION = "central";

export const MAIZE_LOCATIONS = ([
  { id: DEFAULT_LOCATION, name: { en: "Maize Central", es: "Maize Centro" }, opensAt: 8, closesAt: 22 },
  { id: "east", name: { en: "Maize East", es: "Maize Este" }, opensAt: 9, closesAt: 20 },
  { id: "west", name: { en: "Maize West", es: "Maize Oeste" }, opensAt: 10, closesAt: 19 },
] as const).map((location) => ({
  ...location,
  hours: {
    en: `${clinicHourLabel(location.opensAt, "en")}–${clinicHourLabel(location.closesAt, "en")} ET`,
    es: `${clinicHourLabel(location.opensAt, "es")}–${clinicHourLabel(location.closesAt, "es")} ET`,
  },
}));

export type LocationId = (typeof MAIZE_LOCATIONS)[number]["id"];
type Schedule = { opensAt: number; closesAt: number };

const easternHour = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Detroit",
  hour: "numeric",
  hourCycle: "h23",
});

export function clinicHoursStatus({ opensAt, closesAt }: Schedule, at: Date) {
  const hour = Number(easternHour.format(at));
  if (hour >= opensAt && hour < closesAt) return { open: true, nextHour: closesAt, tomorrow: false };
  return { open: false, nextHour: opensAt, tomorrow: hour >= closesAt };
}

export function clinicHourLabel(hour: number, language: "en" | "es") {
  return new Intl.DateTimeFormat(language === "es" ? "es-US" : "en-US", {
    timeZone: "UTC",
    hour: "numeric",
    hour12: true,
  }).format(new Date(Date.UTC(2020, 0, 1, hour)));
}

export function findMaizeLocation(id: unknown) {
  return MAIZE_LOCATIONS.find((location) => location.id === id);
}

export type LocationWait = {
  locationId: LocationId;
  queueCount: number;
  waitMin: number | null;
  waitMax: number | null;
};

export function summarizeLocationQueues(
  queue: readonly { locationId: string; waitEstimateMin: number | null }[],
): LocationWait[] {
  return MAIZE_LOCATIONS.map(({ id }) => {
    const rows = queue.filter((row) => row.locationId === id);
    const times = rows.flatMap(({ waitEstimateMin }) =>
      waitEstimateMin == null ? [] : [waitEstimateMin],
    );
    return {
      locationId: id,
      queueCount: rows.length,
      waitMin: times.length ? Math.min(...times) : null,
      waitMax: times.length ? Math.max(...times) : null,
    };
  });
}
