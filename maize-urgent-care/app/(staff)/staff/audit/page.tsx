"use client";

import { useEffect, useState } from "react";
import { findMaizeLocation } from "@/lib/locations";
import { useStaffLocation } from "../staff-location";
import { formatWhen } from "../format";

type Row = { id: string; type: string; actor: string; patientName: string | null; locationId: string | null; occurredAt: string };

export default function AuditPage() {
  const { location } = useStaffLocation();
  const [events, setEvents] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [eventType, setEventType] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/staff/events", { cache: "no-store", signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<{ events: Row[] }>;
      })
      .then((body) => { if (!controller.signal.aborted) setEvents(body.events); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);

  const scopedEvents = (events ?? []).filter((event) => !location || event.locationId === location.id);
  const eventTypes = [...new Set(scopedEvents.map((event) => event.type))].sort();
  const selectedType = eventTypes.includes(eventType) ? eventType : "";
  const visibleEvents = scopedEvents.filter((event) => !selectedType || event.type === selectedType);
  return (
    <div>
      <h1 className="text-3xl font-semibold text-[#00274c]">Audit log</h1>
      <p className="mt-1 text-sm text-[#00274c]/75">{location?.name.en ?? "All clinics"} · Last 200 recorded events across clinics</p>
      <label className="mt-4 grid max-w-xs gap-1 text-sm font-semibold">
        Event type
        <select value={selectedType} onChange={(event) => setEventType(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          <option value="">All event types</option>
          {eventTypes.map((type) => <option key={type} value={type}>{type.replace(/[._]/g, " ")}</option>)}
        </select>
      </label>
      {error ? <p role="alert" className="mt-4 text-sm">Could not load the audit log.</p> : null}
      {!events && !error ? <p className="mt-4 text-sm">Loading audit log…</p> : null}
      {events && visibleEvents.length === 0 ? <p className="mt-4 text-sm">No events match this view.</p> : null}
      <ul className="mt-4 space-y-2">
        {visibleEvents.map((event) => (
          <li key={event.id} className="rounded-2xl border border-[#00274c]/15 bg-white px-4 py-3 text-sm">
            <p className="font-semibold">{event.type}</p>
            <p className="text-[#00274c]/70">{findMaizeLocation(event.locationId)?.name.en ?? "Clinic not recorded"} · {event.patientName ?? "Clinic event"} · {event.actor} · {formatWhen(event.occurredAt)} ET</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
