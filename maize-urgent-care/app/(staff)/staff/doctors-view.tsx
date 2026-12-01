"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CARE_FOCUS } from "@/lib/careFocus";
import { findMaizeLocation, MAIZE_LOCATIONS } from "@/lib/locations";
import type { DoctorRoster } from "@/lib/staff/providers";
import { formatWhen, statusLabel } from "./format";
import { useStaffLocation } from "./staff-location";
import { EsiBadge } from "./ui";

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
        <section key={clinic.id} aria-labelledby={`doctor-clinic-${clinic.id}`}>
          <h2 id={`doctor-clinic-${clinic.id}`} className="text-lg font-semibold">{clinic.name.en}</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {clinicDoctors.map((doctor) => {
              const initials = doctor.name.replace(/^Dr\.\s*/, "").replace(/\(.*?\)/g, "").trim().slice(0, 2).toUpperCase();
              const current = doctor.currentPatient;
              return (
                <li key={doctor.id} className="flex flex-col rounded-2xl border border-[#00274c]/15 bg-white p-4">
                  <div className="flex items-start gap-3">
                    <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-sm font-bold ${doctor.status === "available" ? "bg-emerald-100 text-emerald-900" : doctor.status === "with_patient" ? "bg-[#00274c] text-[#ffcb05]" : doctor.status === "late" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`} aria-hidden="true">{initials}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">{doctor.name}</p>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${DOCTOR_TONES[doctor.status]}`}>{statusLabel(doctor.status)}</span>
                      </div>
                      <p className="mt-0.5 text-sm text-[#00274c]/70">{doctor.careFocuses.map((focus) => CARE_FOCUS[focus]).join(" · ") || "No care focus listed"}</p>
                    </div>
                  </div>
                  <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-sm">
                    {current ? (
                      <p>
                        <span className="text-xs font-semibold text-[#00274c]/60">{current.status === "in_progress" ? "With" : "Called"} · {current.roomName ?? "no room"}</span>
                        <Link href={`/staff/patients/${current.id}`} className="mt-0.5 flex items-center gap-2 font-semibold hover:underline">{current.name} <EsiBadge level={current.esiLevel} /></Link>
                      </p>
                    ) : doctor.status === "late" ? (
                      <p className="text-amber-900">Running {doctor.lateMinutes ?? "?"} min late{doctor.expectedBackAt ? ` · expected ${formatWhen(doctor.expectedBackAt)} ET` : ""}</p>
                    ) : doctor.status === "off" ? <p className="text-[#00274c]/60">Off duty</p> : <p className="text-emerald-900">Free for the next patient</p>}
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-center text-xs">
                    <div className="rounded-lg border border-[#00274c]/10 py-2"><dt className="text-[#00274c]/60">Seen today</dt><dd className="text-lg font-semibold tabular-nums">{doctor.seenToday}</dd></div>
                    <div className="rounded-lg border border-[#00274c]/10 py-2"><dt className="text-[#00274c]/60">Assigned, waiting</dt><dd className="text-lg font-semibold tabular-nums">{doctor.queued}</dd></div>
                  </dl>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {doctors?.some((doctor) => !findMaizeLocation(doctor.locationId)) ? <p className="text-sm">Some doctors don’t have a recognized clinic.</p> : null}
    </div>
  );
}
