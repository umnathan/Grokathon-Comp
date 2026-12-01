export const DEFAULT_LOCATION = "central";

export const MAIZE_LOCATIONS = [
  { id: DEFAULT_LOCATION, name: { en: "Maize Central", es: "Maize Centro" }, hours: { en: "8 AM–10 PM ET", es: "8 a. m.–10 p. m. ET" } },
  { id: "east", name: { en: "Maize East", es: "Maize Este" }, hours: { en: "9 AM–8 PM ET", es: "9 a. m.–8 p. m. ET" } },
  { id: "west", name: { en: "Maize West", es: "Maize Oeste" }, hours: { en: "10 AM–7 PM ET", es: "10 a. m.–7 p. m. ET" } },
] as const;

export type LocationId = (typeof MAIZE_LOCATIONS)[number]["id"];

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
