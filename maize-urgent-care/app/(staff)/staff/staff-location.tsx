"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { findMaizeLocation, MAIZE_LOCATIONS, type LocationId } from "@/lib/locations";

type StaffLocation = LocationId | "all";
const STORAGE_KEY = "maize-staff-location";
const LocationContext = createContext<{
  selection: StaffLocation;
  setSelection: (selection: StaffLocation) => void;
} | null>(null);

export function StaffLocationProvider({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<StaffLocation>("all");
  useEffect(() => {
    try {
      setSelection(findMaizeLocation(sessionStorage.getItem(STORAGE_KEY))?.id ?? "all");
    } catch {}
  }, []);

  const chooseLocation = useCallback((value: StaffLocation) => {
    setSelection(value);
    try { sessionStorage.setItem(STORAGE_KEY, value); } catch {}
  }, []);

  return <LocationContext.Provider value={{ selection, setSelection: chooseLocation }}>{children}</LocationContext.Provider>;
}

export function useStaffLocation() {
  const context = useContext(LocationContext);
  if (!context) throw new Error("Staff location provider is missing.");
  return { ...context, location: findMaizeLocation(context.selection) };
}

export function StaffLocationSelect() {
  const { selection, setSelection } = useStaffLocation();
  return (
    <label className="flex items-center gap-2 text-sm font-semibold">
      <span className="sr-only 2xl:not-sr-only">Workspace</span>
      <select
        className="rounded-lg border border-white/35 bg-[#00274c] px-3 py-2 text-white"
        value={selection}
        onChange={(event) => setSelection(findMaizeLocation(event.target.value)?.id ?? "all")}
      >
        <option value="all">All clinics</option>
        {MAIZE_LOCATIONS.map((location) => <option key={location.id} value={location.id}>{location.name.en}</option>)}
      </select>
    </label>
  );
}
