"use client";

import { useEffect, useState } from "react";
import { CARE_FOCUS } from "@/lib/careFocus";
import { findMaizeLocation, MAIZE_LOCATIONS } from "@/lib/locations";
import type { DoctorRoster } from "@/lib/staff/providers";
import { formatWhen, statusLabel } from "./format";
import { useStaffLocation } from "./staff-location";

const DOCTOR_TONES = {
  available: "bg-emerald-50 text-emerald-900",
  with_patient: "bg-blue-50 text-blue-900",
  late: "bg-amber-50 text-amber-900",
  off: "bg-slate-100 text-slate-800",
};

export function DoctorsView() {
  const { selection, location } = useStaffLocation();
  const [result, setResult] = useState<{ selection: string; doctors: DoctorRoster } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const query = location ? `?location=${location.id}` : "";
        const response = await fetch(`/api/staff/providers${query}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as { doctors: DoctorRoster };
        if (!controller.signal.aborted) {
          setResult({ selection, doctors: body.doctors });
          setError(null);
        }
      } catch {
        if (!controller.signal.aborted) setError(selection);
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [location, selection]);

  const doctors = result?.selection === selection ? result.doctors : null;
  const available = doctors?.filter((doctor) => doctor.status === "available").length;
  const unavailable = error === selection;
  const groups = (location ? [location] : MAIZE_LOCATIONS).map((clinic) => ({
    clinic,
    doctors: doctors?.filter((doctor) => doctor.locationId === clinic.id) ?? [],
  }));
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Doctors &amp; Availability</h1>
        <p className="mt-1 text-sm text-[#00274c]/75">{location?.name.en ?? "All clinics"} · Fictional roster</p>
        {doctors ? <p className="mt-2 text-sm font-semibold">{available} of {doctors.length} available</p> : null}
      </header>
      {unavailable ? <p role="alert" className="text-sm">Couldn’t refresh the roster.{doctors ? " Showing the last update." : ""}</p> : null}
      {!doctors && !unavailable ? <p className="text-sm" role="status">Loading roster…</p> : null}
      {doctors && doctors.length === 0 ? <p className="text-sm">No doctors are listed for this workspace.</p> : null}
      {groups.filter((group) => group.doctors.length).map(({ clinic, doctors: clinicDoctors }) => (
        <section key={clinic.id} className="overflow-hidden rounded-2xl border border-[#00274c]/15 bg-white" aria-labelledby={`doctor-clinic-${clinic.id}`}>
          <h2 id={`doctor-clinic-${clinic.id}`} className="border-b border-[#00274c]/10 bg-slate-50 px-4 py-3 font-semibold">{clinic.name.en}</h2>
          <ul className="divide-y divide-[#00274c]/10">
            {clinicDoctors.map((doctor) => (
              <li key={doctor.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-semibold">{doctor.name}</p>
                  <p className="mt-1 text-sm text-[#00274c]/75">{doctor.careFocuses.map((focus) => CARE_FOCUS[focus]).join(" · ") || "No care focus listed"}</p>
                </div>
                <div className="sm:text-right">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${DOCTOR_TONES[doctor.status]}`}>{statusLabel(doctor.status)}</span>
                  {doctor.status === "late" && doctor.expectedBackAt ? <p className="mt-2 text-xs">Expected {formatWhen(doctor.expectedBackAt)} ET</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {doctors?.some((doctor) => !findMaizeLocation(doctor.locationId)) ? <p className="text-sm">Some doctors don’t have a recognized clinic.</p> : null}
    </div>
  );
}
