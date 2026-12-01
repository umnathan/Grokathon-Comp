import { DEFAULT_LOCATION, findMaizeLocation } from "@/lib/locations";
import { ApiError } from "@/lib/staff/http";

export function parseStaffLocation(value: unknown) {
  const location = findMaizeLocation(value);
  if (!location) throw new ApiError(400, "invalid_location", "Choose Central, East, or West.");
  return location;
}

export function staffLocationOrCentral(value: unknown) {
  return parseStaffLocation(value === undefined ? DEFAULT_LOCATION : value);
}

export function eventLocation(payload: unknown, ...relatedLocations: Array<string | null | undefined>) {
  if (payload && typeof payload === "object" && "location_id" in payload) {
    const explicit = findMaizeLocation(payload.location_id);
    if (explicit) return explicit.id;
  }
  for (const id of relatedLocations) {
    const location = findMaizeLocation(id);
    if (location) return location.id;
  }
  return null;
}
