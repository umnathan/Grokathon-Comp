"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { MAIZE_LOCATIONS, type LocationId } from "@/lib/locations";
import type { BoardPatient } from "@/lib/staff/boardOrder";

import { formatClock } from "./format";
import { actorLabel, describeEvent, type FeedEvent } from "./ui";

type Room = { id: string; locationId: string; name: string; status: string; activePatientId: string | null };
type Counts = { redFlags: number; approvals: number; messages: number };

const ROOM_TONE: Record<string, string> = {
  available: "bg-emerald-500 text-white",
  occupied: "bg-[#00274c] text-white",
  cleaning: "bg-amber-400 text-[#00274c]",
  down: "bg-red-600 text-white",
};

function usePoll<T>(url: string, intervalMs: number, reloadToken: number) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as T;
        if (!ignore) { setData(body); setFailed(false); }
      } catch {
        if (!ignore) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), intervalMs);
    return () => { ignore = true; clearInterval(timer); };
  }, [url, intervalMs, reloadToken]);
  return { data, failed };
}

const card = "rounded-2xl border border-[#00274c]/15 bg-white p-4";

export function BoardRail({
  patients,
  locationId,
  reloadToken,
  pending,
  callError,
  onCallNext,
}: {
  patients: BoardPatient[];
  locationId: LocationId | null;
  reloadToken: number;
  pending: string | null;
  callError: { locationId: string; message: string } | null;
  onCallNext: (locationId: LocationId) => void;
}) {
  const rooms = usePoll<{ rooms: Room[] }>("/api/rooms", 4000, reloadToken).data?.rooms ?? [];
  const counts = usePoll<Counts>(`/api/staff/counts${locationId ? `?location=${locationId}` : ""}`, 4000, reloadToken).data;
  const feed = usePoll<{ events: (FeedEvent & { patientId?: string | null })[] }>("/api/staff/events", 5000, reloadToken);
  const clinics = MAIZE_LOCATIONS.filter((clinic) => !locationId || clinic.id === locationId);
  const events = (feed.data?.events ?? []).filter((event) => !locationId || event.locationId === locationId).slice(0, 8);

  return (
    <aside className="space-y-4 xl:sticky xl:top-28 xl:max-h-[calc(100vh-8rem)] xl:overflow-y-auto xl:pr-1" aria-label="Clinic status">
      <section className={card} aria-labelledby="call-next-title">
        <h2 id="call-next-title" className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">Call next</h2>
        <ul className="mt-3 space-y-2">
          {clinics.map((clinic) => {
            const waiting = patients.filter((p) => p.locationId === clinic.id && (p.status === "waiting" || p.status === "escalated")).length;
            const free = rooms.filter((room) => room.locationId === clinic.id && room.status === "available").length;
            const key = `call-next:${clinic.id}`;
            return (
              <li key={clinic.id}>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{clinic.name.en}</p>
                    <p className="text-xs text-[#00274c]/70">{waiting} waiting · {free} {free === 1 ? "room" : "rooms"} free</p>
                  </div>
                  <button type="button" disabled={pending !== null || waiting === 0 || free === 0} onClick={() => onCallNext(clinic.id)}
                    title={waiting === 0 ? "No one is waiting" : free === 0 ? "No room is free" : "Lowest ESI, then earliest arrival"}
                    className="shrink-0 cursor-pointer rounded-full bg-[#00274c] px-3 py-1.5 text-xs font-semibold text-[#ffcb05] disabled:cursor-not-allowed disabled:opacity-40">
                    {pending === key ? "Calling…" : "Call next"}
                  </button>
                </div>
                {callError?.locationId === clinic.id ? <p className="mt-1 px-1 text-xs text-red-800" role="alert">{callError.message}</p> : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section className={card} aria-labelledby="attention-title">
        <h2 id="attention-title" className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">Needs staff</h2>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Link href="/staff/board" className={`rounded-xl px-2 py-3 ${counts?.redFlags ? "bg-red-50 text-red-800" : "bg-slate-50"}`}>
            <p className="text-2xl font-bold tabular-nums">{counts?.redFlags ?? "—"}</p>
            <p className="text-[11px] font-medium leading-tight">Open red flags</p>
          </Link>
          <Link href="/staff/approvals" className={`rounded-xl px-2 py-3 ${counts?.approvals ? "bg-[#ffcb05]/30" : "bg-slate-50"}`}>
            <p className="text-2xl font-bold tabular-nums">{counts?.approvals ?? "—"}</p>
            <p className="text-[11px] font-medium leading-tight">Grok proposals</p>
          </Link>
          <div className={`rounded-xl px-2 py-3 ${counts?.messages ? "bg-sky-50 text-sky-900" : "bg-slate-50"}`}>
            <p className="text-2xl font-bold tabular-nums">{counts?.messages ?? "—"}</p>
            <p className="text-[11px] font-medium leading-tight">Messages to answer</p>
          </div>
        </div>
      </section>

      <section className={card} aria-labelledby="rooms-title">
        <div className="flex items-center justify-between">
          <h2 id="rooms-title" className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">Rooms</h2>
          <Link href="/staff/rooms" className="text-xs font-semibold underline underline-offset-4">Floor map</Link>
        </div>
        <div className="mt-3 space-y-3">
          {clinics.map((clinic) => {
            const clinicRooms = rooms.filter((room) => room.locationId === clinic.id).sort((a, b) => a.name.localeCompare(b.name));
            return (
              <div key={clinic.id}>
                <p className="text-xs font-semibold text-[#00274c]/70">{clinic.name.en}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {clinicRooms.length === 0 ? <span className="text-xs text-[#00274c]/60">No rooms</span> : null}
                  {clinicRooms.map((room) => (
                    <span key={room.id} title={`${room.name} · ${room.status}`} className={`rounded-md px-2 py-1 text-[11px] font-semibold ${ROOM_TONE[room.status] ?? "bg-slate-200"}`}>
                      {room.name}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
          <p className="flex flex-wrap gap-3 text-[11px] text-[#00274c]/70">
            {Object.entries(ROOM_TONE).map(([status, tone]) => (
              <span key={status} className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-sm ${tone}`} />{status}</span>
            ))}
          </p>
        </div>
      </section>

      <section className="rounded-2xl bg-[#00274c] p-4 text-white" aria-labelledby="feed-title">
        <div className="flex items-center justify-between">
          <h2 id="feed-title" className="text-sm font-semibold uppercase tracking-wide text-[#ffcb05]">Live activity</h2>
          <Link href="/staff/audit" className="text-xs underline underline-offset-4">Full log</Link>
        </div>
        {feed.failed ? <p className="mt-2 text-xs text-white/80" role="status">Activity refresh unavailable.</p> : null}
        {feed.data && events.length === 0 ? <p className="mt-2 text-sm text-white/80">No activity yet.</p> : null}
        <ol className="mt-2 divide-y divide-white/10">
          {events.map((event) => {
            const { icon, text } = describeEvent(event);
            const actor = actorLabel(event.actor);
            const body = <span className="text-sm leading-snug">{text}</span>;
            return (
              <li key={event.id} className="flex gap-2.5 py-2">
                <span aria-hidden="true" className="mt-0.5 w-5 shrink-0 text-center">{icon}</span>
                <div className="min-w-0 flex-1">
                  {event.patientId ? <Link href={`/staff/patients/${event.patientId}`} className="hover:underline">{body}</Link> : body}
                  <p className="mt-1 flex items-center gap-2 text-[11px] text-white/70">
                    <span className={`rounded-full px-1.5 py-0.5 font-semibold ${actor.tone}`}>{actor.text}</span>
                    {formatClock(event.occurredAt)} ET
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </aside>
  );
}
