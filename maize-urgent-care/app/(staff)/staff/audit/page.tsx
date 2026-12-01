"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { findMaizeLocation } from "@/lib/locations";
import { useStaffLocation } from "../staff-location";
import { formatWhen } from "../format";
import { actorLabel, describeEvent } from "../ui";

type Row = { id: string; type: string; actor: string; patientId: string | null; patientName: string | null; locationId: string | null; occurredAt: string; payload?: unknown };

const ACTOR_FILTERS = [
  ["", "Everyone"],
  ["grok", "Grok + fallback"],
  ["staff", "Staff"],
  ["patient", "Patients"],
] as const;

export default function AuditPage() {
  const { location } = useStaffLocation();
  const [events, setEvents] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);
  const [eventType, setEventType] = useState("");
  const [actor, setActor] = useState<(typeof ACTOR_FILTERS)[number][0]>("");

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch("/api/staff/events", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as { events: Row[] };
        if (!ignore) { setEvents(body.events); setError(false); }
      } catch {
        if (!ignore) setError(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 8000);
    return () => { ignore = true; clearInterval(timer); };
  }, []);

  const scopedEvents = (events ?? []).filter((event) => !location || event.locationId === location.id);
  const eventTypes = [...new Set(scopedEvents.map((event) => event.type))].sort();
  const selectedType = eventTypes.includes(eventType) ? eventType : "";
  const matchesActor = (value: string) =>
    !actor || (actor === "grok" ? value.startsWith("grok") || value === "system" : value === actor);
  const visibleEvents = scopedEvents.filter((event) => (!selectedType || event.type === selectedType) && matchesActor(event.actor));
  const automated = scopedEvents.filter((event) => event.actor.startsWith("grok") || event.actor === "system").length;

  return (
    <div>
      <h1 className="text-2xl font-semibold text-[#00274c]">Audit log</h1>
      <p className="mt-1 text-sm text-[#00274c]/75">
        <span className="font-semibold text-[#00274c]">{location?.name.en ?? "All clinics"}</span> · last 200 recorded events · append-only
        {events ? ` · ${automated} of ${scopedEvents.length} by Grok or its fallback` : ""}
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex gap-1 rounded-full border border-[#00274c]/15 bg-white p-1" role="group" aria-label="Filter by who acted">
          {ACTOR_FILTERS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={actor === value} onClick={() => setActor(value)}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold ${actor === value ? "bg-[#00274c] text-[#ffcb05]" : "hover:bg-slate-100"}`}>
              {label}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-xs font-semibold text-[#00274c]/70">
          Event type
          <select value={selectedType} onChange={(event) => setEventType(event.target.value)} className="rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]">
            <option value="">All event types</option>
            {eventTypes.map((type) => <option key={type} value={type}>{type.replace(/[._]/g, " ")}</option>)}
          </select>
        </label>
      </div>
      {error ? <p role="alert" className="mt-4 text-sm">Could not refresh the audit log.</p> : null}
      {!events && !error ? <p className="mt-4 text-sm">Loading audit log…</p> : null}
      {events && visibleEvents.length === 0 ? <p className="mt-4 text-sm">No events match this view.</p> : null}
      <ol className="mt-4 divide-y divide-[#00274c]/10 overflow-hidden rounded-2xl border border-[#00274c]/15 bg-white empty:hidden">
        {visibleEvents.map((event) => {
          const { icon, text } = describeEvent(event);
          const who = actorLabel(event.actor);
          return (
            <li key={event.id} className="flex gap-3 px-4 py-3 text-sm">
              <span aria-hidden="true" className="w-6 shrink-0 text-center text-base">{icon}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {event.patientId ? <Link href={`/staff/patients/${event.patientId}`} className="hover:underline">{text}</Link> : text}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#00274c]/65">
                  <span className={`rounded-full px-1.5 py-0.5 font-semibold ${who.tone}`}>{who.text}</span>
                  <span>{findMaizeLocation(event.locationId)?.name.en ?? "Clinic not recorded"}</span>
                  <span>·</span>
                  <span>{formatWhen(event.occurredAt)} ET</span>
                  <code className="rounded bg-slate-100 px-1 text-[11px]">{event.type}</code>
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
