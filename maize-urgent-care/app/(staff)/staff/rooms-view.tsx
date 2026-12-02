"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { MAIZE_LOCATIONS } from "@/lib/locations";
import { sendJson } from "./api-client";
import { formatElapsed, formatWhen, statusLabel } from "./format";
import { useStaffLocation } from "./staff-location";
import { EsiBadge } from "./ui";
import type { FlowPlan } from "@/lib/flow";

type RoomJson = {
  id: string;
  locationId: string;
  name: string;
  status: "available" | "occupied" | "cleaning" | "down";
  downReason: string | null;
  updatedAt: string;
  activePatientId?: string | null;
  activePatient?: { id: string; name: string; status: string; esiLevel: number | null; providerName: string | null; calledAt: string | null } | null;
};

const fieldClass =
  "rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]";
const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

const ROOM_FILTERS = ["all", "available", "occupied", "cleaning", "down"] as const;

export function RoomsView() {
  const { location } = useStaffLocation();
  const [rooms, setRooms] = useState<RoomJson[] | null>(null);
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [reloadToken, setReloadToken] = useState(0);
  const [statusFilter, setStatusFilter] = useState<(typeof ROOM_FILTERS)[number]>("all");

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);
  const [flow, setFlow] = useState<FlowPlan | null>(null);

  // Who the flow plan would call next at each clinic, so room buttons only offer calls that can work.
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch("/api/staff/flow", { cache: "no-store" });
        if (response.ok && !ignore) setFlow((await response.json()) as FlowPlan);
      } catch {}
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { ignore = true; clearInterval(timer); };
  }, [reloadToken]);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;

    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch("/api/rooms", { cache: "no-store", signal: controller.signal });
        const payload = (await response.json()) as { rooms?: RoomJson[]; message?: string };
        if (!response.ok || !payload.rooms) {
          throw new Error(payload.message ?? "Could not load rooms.");
        }
        if (!controller.signal.aborted) {
          setRooms(payload.rooms);
          setLastRefresh(Date.now());
          setLoadError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : "Could not load rooms.");
        }
      } finally {
        loading = false;
      }
    }

    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [reloadToken]);

  async function addRoom(locationId: string) {
    const key = `add:${locationId}`;
    const name = names[locationId] ?? "";
    if (!name.trim()) {
      setActionError({ key, message: "Enter a room name." });
      return;
    }
    setPending(key);
    setActionError(null);
    try {
      await sendJson("/api/rooms", "POST", { name: name.trim(), locationId });
      setNames((current) => ({ ...current, [locationId]: "" }));
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "Could not add that room.",
      });
    } finally {
      setPending(null);
    }
  }

  async function markDown(room: RoomJson) {
    const key = `down:${room.id}`;
    const downReason = (reasons[room.id] ?? "").trim();
    if (!downReason) {
      setActionError({ key, message: "Add a reason before marking the room down." });
      return;
    }
    setPending(key);
    setActionError(null);
    try {
      await sendJson(`/api/rooms/${room.id}`, "PATCH", { status: "down", downReason });
      setReasons((current) => ({ ...current, [room.id]: "" }));
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "Could not mark the room down.",
      });
    } finally {
      setPending(null);
    }
  }

  async function callNextPatient(room: RoomJson) {
    const key = `call:${room.id}`;
    setPending(key);
    setActionError(null);
    try {
      const next = flow?.clinics.find((clinic) => clinic.locationId === room.locationId)?.next;
      await sendJson("/api/rooms/call-next", "POST", {
        locationId: room.locationId,
        roomId: room.id,
        ...(next && !next.blockedByFlag ? { patientId: next.patientId, ...(next.callableNow ? { providerId: next.doctorId } : {}) } : {}),
      });
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "Call next was not applied.",
      });
    } finally {
      setPending(null);
    }
  }

  async function markAvailable(room: RoomJson) {
    const key = `available:${room.id}`;
    setPending(key);
    setActionError(null);
    try {
      await sendJson(`/api/rooms/${room.id}`, "PATCH", { status: "available" });
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "Could not mark the room available.",
      });
    } finally {
      setPending(null);
    }
  }

  const workspaceRooms = (rooms ?? []).filter((room) => !location || room.locationId === location.id);
  const visibleRooms = workspaceRooms.filter((room) => statusFilter === "all" || room.status === statusFilter);
  const groups = (location ? [location] : MAIZE_LOCATIONS).map((clinic) => ({
    clinic,
    rooms: visibleRooms.filter((room) => room.locationId === clinic.id),
    all: workspaceRooms.filter((room) => room.locationId === clinic.id),
  }));
  const now = lastRefresh ?? Date.now();
  const clinicPlan = (room: RoomJson) => flow?.clinics.find((clinic) => clinic.locationId === room.locationId);
  const callable = (room: RoomJson) => {
    const plan = clinicPlan(room);
    return !flow || Boolean(plan?.next && !plan.next.blockedByFlag && plan.next.callableNow);
  };
  const callLabel = (room: RoomJson) => {
    const plan = clinicPlan(room);
    if (!flow) return "Call next patient here";
    if (!plan?.next) return "No one waiting";
    if (plan.next.blockedByFlag) return "Acknowledge red flag first";
    if (!plan.next.callableNow) return `Doctor free in ~${Math.max(1, plan.next.etaMin)} min`;
    return `Call ${plan.next.name.split(" ")[0]} here`;
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Rooms</h1>
          <p className="mt-1 text-sm text-[#00274c]/75"><span className="font-semibold text-[#00274c]">{location?.name.en ?? "All clinics"}</span> · live floor map, refreshes every 3 seconds</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter rooms by status">
          {ROOM_FILTERS.map((filter) => {
            const count = filter === "all" ? workspaceRooms.length : workspaceRooms.filter((room) => room.status === filter).length;
            return (
              <button key={filter} type="button" aria-pressed={statusFilter === filter} onClick={() => setStatusFilter(filter)}
                className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold ${statusFilter === filter ? "border-[#00274c] bg-[#00274c] text-white" : "border-[#00274c]/20 bg-white hover:bg-slate-50"}`}>
                {filter !== "all" ? <span className={`h-2.5 w-2.5 rounded-sm ${DOT[filter]}`} aria-hidden="true" /> : null}
                {filter === "all" ? "All" : statusLabel(filter)}
                <span className="tabular-nums opacity-70">{rooms ? count : "—"}</span>
              </button>
            );
          })}
        </div>
      </div>

      {loadError ? (
        <p className="mt-4 rounded-xl border border-[#00274c]/20 bg-white px-4 py-3 text-sm" role="alert">
          {rooms ? "Couldn’t refresh. Showing the last loaded room statuses. " : ""}{loadError}
        </p>
      ) : null}
      {!rooms && !loadError ? <p className="mt-6 text-sm">Loading rooms…</p> : null}

      <div className="mt-6 space-y-8">
        {groups.map(({ clinic, rooms: clinicRooms, all }) => {
          const free = all.filter((room) => room.status === "available").length;
          const addKey = `add:${clinic.id}`;
          return (
            <section key={clinic.id} aria-labelledby={`rooms-${clinic.id}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={`rooms-${clinic.id}`} className="text-lg font-semibold">{clinic.name.en}</h2>
                <p className="text-sm text-[#00274c]/70">{free} of {all.length} {all.length === 1 ? "room" : "rooms"} free · open {clinic.hours.en}</p>
              </div>
              <div className="mt-3 grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {clinicRooms.map((room) => {
                  const callKey = `call:${room.id}`;
                  const availableKey = `available:${room.id}`;
                  const downKey = `down:${room.id}`;
                  const patient = room.activePatient;
                  const occupied = room.status === "occupied";
                  return (
                    <article key={room.id} className={`flex min-h-48 flex-col rounded-2xl border-2 p-4 ${TILE[room.status]}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-xl font-bold">{room.name}</h3>
                          <p className={`mt-0.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide ${occupied ? "text-[#ffcb05]" : ""}`}>
                            <span aria-hidden="true">{ICON[room.status]}</span>{statusLabel(room.status)}
                            {room.status === "cleaning" || room.status === "down" ? <span className="font-normal normal-case opacity-75">· {formatElapsed(room.updatedAt, now)}</span> : null}
                          </p>
                        </div>
                        <details className="relative">
                          <summary className={`cursor-pointer list-none rounded-lg px-2 py-1 text-lg leading-none ${occupied ? "hover:bg-white/10" : "hover:bg-black/5"}`} aria-label={`Manage ${room.name}`}>⋯</summary>
                          <div className="absolute right-0 z-20 mt-1 w-64 rounded-xl border border-[#00274c]/15 bg-white p-3 text-[#00274c] shadow-lg">
                            {room.status !== "down" ? (
                              <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void markDown(room); }}>
                                <label className="block text-xs font-semibold">
                                  Take out of service: reason
                                  <input className={`${fieldClass} mt-1 w-full font-normal`} value={reasons[room.id] ?? ""}
                                    onChange={(event) => setReasons((current) => ({ ...current, [room.id]: event.target.value }))}
                                    placeholder="Exam light failed (synthetic)" />
                                </label>
                                <button type="submit" className={outlineButton} disabled={pending !== null}>{pending === downKey ? "Marking down…" : "Mark down"}</button>
                              </form>
                            ) : <p className="text-xs">Use “Back in service” on the tile.</p>}
                            <p className="mt-2 text-[11px] text-[#00274c]/60">Updated {formatWhen(room.updatedAt)} ET</p>
                          </div>
                        </details>
                      </div>

                      <div className="mt-3 flex-1 text-sm">
                        {occupied && patient ? (
                          <>
                            <Link href={`/staff/patients/${patient.id}`} className="font-semibold text-white underline-offset-4 hover:underline">{patient.name}</Link>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/80">
                              <EsiBadge level={patient.esiLevel} />
                              <span>{patient.status === "in_progress" ? "With clinician" : "Called · on the way"}</span>
                            </div>
                            <p className="mt-2 text-xs text-white/75">{patient.providerName ?? "No provider"}{patient.calledAt ? ` · ${formatElapsed(patient.calledAt, now)} in room` : ""}</p>
                          </>
                        ) : occupied ? <p className="text-white/80">Occupied</p> : null}
                        {room.status === "available" ? <p className="text-emerald-900/80">Ready for the next patient.</p> : null}
                        {room.status === "cleaning" ? <p className="text-amber-900/80">Being cleaned after the last visit.</p> : null}
                        {room.status === "down" ? <p className="text-red-900"><span className="font-semibold">Out of service.</span> {room.downReason ?? ""}</p> : null}
                      </div>

                      <div className="mt-3">
                        {room.status === "available" ? (
                          <button type="button" className={`${blueButton} w-full`} disabled={pending !== null || !callable(room)} onClick={() => void callNextPatient(room)}>
                            {pending === callKey ? "Calling…" : callLabel(room)}
                          </button>
                        ) : null}
                        {room.status === "cleaning" ? (
                          <button type="button" className="w-full cursor-pointer rounded-full bg-amber-500 px-4 py-2 text-sm font-semibold text-[#00274c] hover:bg-amber-400 disabled:opacity-60" disabled={pending !== null} onClick={() => void markAvailable(room)}>
                            {pending === availableKey ? "Saving…" : "✓ Mark clean"}
                          </button>
                        ) : null}
                        {room.status === "down" ? (
                          <button type="button" className={`${outlineButton} w-full`} disabled={pending !== null} onClick={() => void markAvailable(room)}>
                            {pending === availableKey ? "Saving…" : "Back in service"}
                          </button>
                        ) : null}
                        {occupied && patient ? (
                          <Link href={`/staff/patients/${patient.id}`} className="block w-full rounded-full bg-white/10 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-white/20">Open visit →</Link>
                        ) : null}
                        {actionError && [callKey, availableKey, downKey].includes(actionError.key) ? (
                          <p className={`mt-2 text-xs ${occupied ? "text-white" : "text-red-800"}`} role="alert">{actionError.message}</p>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
                {statusFilter === "all" ? (
                  <details className="group rounded-2xl border-2 border-dashed border-[#00274c]/20 p-4 open:bg-white">
                    <summary className="flex h-full min-h-16 cursor-pointer list-none items-center justify-center text-sm font-semibold text-[#00274c]/70 hover:text-[#00274c] group-open:min-h-0 group-open:justify-start">
                      + Add a room at {clinic.name.en}
                    </summary>
                    <form className="mt-3 space-y-2" onSubmit={(event) => { event.preventDefault(); void addRoom(clinic.id); }}>
                      <label className="sr-only" htmlFor={`new-room-${clinic.id}`}>Room name</label>
                      <input id={`new-room-${clinic.id}`} className={`${fieldClass} w-full`} value={names[clinic.id] ?? ""} onChange={(event) => setNames((current) => ({ ...current, [clinic.id]: event.target.value }))} placeholder="Room 4" />
                      <button type="submit" className={`${outlineButton} w-full`} disabled={pending !== null}>{pending === addKey ? "Adding…" : "Add room"}</button>
                      {actionError?.key === addKey ? <p className="text-xs text-red-800" role="alert">{actionError.message}</p> : null}
                    </form>
                  </details>
                ) : null}
                {statusFilter !== "all" && clinicRooms.length === 0 ? <p className="text-sm text-[#00274c]/60">No {statusLabel(statusFilter).toLowerCase()} rooms.</p> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

const TILE: Record<RoomJson["status"], string> = {
  available: "border-emerald-300 bg-emerald-50 text-emerald-950",
  occupied: "border-[#00274c] bg-[#00274c] text-white",
  cleaning: "border-amber-300 bg-[repeating-linear-gradient(135deg,#fffbeb_0,#fffbeb_10px,#fef3c7_10px,#fef3c7_20px)] text-amber-950",
  down: "border-red-300 bg-red-50 text-red-950",
};
const DOT: Record<RoomJson["status"], string> = {
  available: "bg-emerald-500",
  occupied: "bg-[#00274c]",
  cleaning: "bg-amber-400",
  down: "bg-red-600",
};
const ICON: Record<RoomJson["status"], string> = { available: "●", occupied: "🩺", cleaning: "🧽", down: "⛔" };
