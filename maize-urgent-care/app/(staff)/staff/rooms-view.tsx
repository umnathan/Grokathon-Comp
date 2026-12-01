"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { MAIZE_LOCATIONS } from "@/lib/locations";
import { sendJson } from "./api-client";
import { formatElapsed, formatWhen, statusLabel } from "./format";
import { useStaffLocation } from "./staff-location";

type RoomJson = {
  id: string;
  locationId: string;
  name: string;
  status: "available" | "occupied" | "cleaning" | "down";
  downReason: string | null;
  updatedAt: string;
  activePatientId?: string | null;
};

const fieldClass =
  "rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]";
const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

const STATUS_STYLES = {
  available: "bg-emerald-50 text-emerald-900 ring-emerald-200",
  occupied: "bg-blue-50 text-blue-900 ring-blue-200",
  cleaning: "bg-amber-50 text-amber-900 ring-amber-200",
  down: "bg-rose-50 text-rose-900 ring-rose-200",
} satisfies Record<RoomJson["status"], string>;
const ROOM_FILTERS = ["all", "available", "occupied", "cleaning", "down"] as const;

export function RoomsView() {
  const { location } = useStaffLocation();
  const [rooms, setRooms] = useState<RoomJson[] | null>(null);
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [reloadToken, setReloadToken] = useState(0);
  const [statusFilter, setStatusFilter] = useState<(typeof ROOM_FILTERS)[number]>("all");

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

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

  async function addRoom() {
    if (!location) return;
    const key = "add";
    if (!name.trim()) {
      setActionError({ key, message: "Enter a room name." });
      return;
    }
    setPending(key);
    setActionError(null);
    try {
      await sendJson("/api/rooms", "POST", { name: name.trim(), locationId: location.id });
      setName("");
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

  async function callNextPatient() {
    if (!location) return;
    const key = "call-next";
    setPending(key);
    setActionError(null);
    try {
      await sendJson("/api/rooms/call-next", "POST", { locationId: location.id });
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
    total: workspaceRooms.filter((room) => room.locationId === clinic.id).length,
  }));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Rooms</h1>
          <p className="mt-1 text-sm text-[#00274c]/75">{location?.name.en ?? "All clinics"} · Refreshes every 3 seconds</p>
        </div>
        <button
          type="button"
          className={blueButton}
          disabled={!location || pending !== null}
          onClick={() => void callNextPatient()}
        >
          {pending === "call-next" ? "Calling…" : location ? `Call next at ${location.name.en}` : "Call next"}
        </button>
      </div>
      {actionError?.key === "call-next" ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}

      {!location ? (
        <p className="mt-3 text-sm">Choose a clinic to call a patient or add a room.</p>
      ) : (
        <details key={location.id} className="mt-3">
          <summary className="w-fit cursor-pointer text-sm font-semibold underline underline-offset-4">
            Add a room at {location.name.en}
          </summary>
          <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            void addRoom();
          }}>
            <label className="text-sm font-medium">
              New room
              <input
                className={`${fieldClass} mt-1 block w-56`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Room 4"
              />
            </label>
            <button type="submit" className={blueButton} disabled={pending !== null}>
              {pending === "add" ? "Adding…" : "Add room"}
            </button>
          </form>
          {actionError?.key === "add" ? <p className="mt-2 text-sm" role="alert">{actionError.message}</p> : null}
        </details>
      )}

      {loadError ? (
        <p className="mt-4 rounded-xl border border-[#00274c]/20 bg-white px-4 py-3 text-sm" role="alert">
          {rooms ? "Couldn’t refresh. Showing the last loaded room statuses. " : ""}{loadError}
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter rooms by status">
        {ROOM_FILTERS.map((filter) => {
          const count = filter === "all" ? workspaceRooms.length : workspaceRooms.filter((room) => room.status === filter).length;
          return <button
            key={filter}
            type="button"
            aria-pressed={statusFilter === filter}
            onClick={() => setStatusFilter(filter)}
            className={`flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${statusFilter === filter ? "border-[#00274c] bg-[#00274c] text-white" : "border-[#00274c]/20 bg-white hover:bg-slate-50"}`}
          >
            {filter === "all" ? "All rooms" : statusLabel(filter)}
            <span className={`min-w-5 rounded-full px-1 text-center text-xs tabular-nums ${filter === "all" ? "bg-slate-100 text-slate-900" : STATUS_STYLES[filter]}`}>{rooms ? count : "—"}</span>
          </button>;
        })}
      </div>
      <p className="mt-3 text-sm text-[#00274c]/75" role="status">
        {rooms ? `Showing ${visibleRooms.length} of ${workspaceRooms.length} rooms.` : loadError ? "" : "Loading rooms…"}
      </p>
      {rooms && visibleRooms.length === 0 ? (
        <p className="mt-4 rounded-xl border border-[#00274c]/15 bg-white p-4 text-sm">
          {workspaceRooms.length ? "No rooms match this status." : "No rooms in this workspace yet."}
        </p>
      ) : null}

      <div className="mt-6 space-y-5">
        {groups.filter((group) => group.rooms.length > 0).map(({ clinic, rooms: clinicRooms, total }) => (
          <section key={clinic.id} className="overflow-hidden rounded-2xl border border-[#00274c]/15 bg-white" aria-labelledby={`rooms-${clinic.id}`}>
            <header className="flex items-center justify-between gap-3 border-b border-[#00274c]/10 bg-slate-50 px-4 py-3 sm:px-5">
              <h2 id={`rooms-${clinic.id}`} className="font-semibold">{clinic.name.en}</h2>
              <p className="text-sm tabular-nums text-[#00274c]/75">{clinicRooms.length === total ? total : `${clinicRooms.length} of ${total}`} {total === 1 ? "room" : "rooms"}</p>
            </header>
            <ul className="divide-y divide-[#00274c]/10">
              {clinicRooms.map((room) => {
                const canDown = room.status === "available" || room.status === "occupied" || room.status === "cleaning";
                const downKey = `down:${room.id}`;
                const availableKey = `available:${room.id}`;
                return (
                  <li key={room.id} className="px-4 py-3 sm:px-5">
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold">{room.name}</h3>
                          <StatusPill status={room.status} />
                          {room.activePatientId ? (
                            <Link href={`/staff/patients/${room.activePatientId}`} className="px-2 py-1 text-sm font-semibold underline underline-offset-4">
                              View visit
                            </Link>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[#00274c]/70">
                          {lastRefresh !== null && (room.status === "cleaning" || room.status === "down") ? (
                            <>{statusLabel(room.status)} for {formatElapsed(room.updatedAt, lastRefresh)} · </>
                          ) : null}
                          Updated <time dateTime={room.updatedAt}>{formatWhen(room.updatedAt)} ET</time>
                        </p>
                        {room.status === "cleaning" ? (
                          <button type="button" className={`${blueButton} mt-2`} disabled={pending !== null} onClick={() => void markAvailable(room)}>
                            {pending === availableKey ? "Marking ready…" : "Mark ready"}
                          </button>
                        ) : null}
                        {actionError?.key === availableKey && room.status === "cleaning" ? <p role="alert" className="mt-2 text-sm">{actionError.message}</p> : null}
                      {room.downReason ? (
                        <p className="mt-3 text-sm leading-relaxed">
                          <span className="font-semibold">Reason. </span>
                          {room.downReason}
                        </p>
                      ) : null}

                      </div>
                      <details className="w-full sm:w-64">
                        <summary className="w-fit cursor-pointer rounded-lg border border-[#00274c]/20 px-3 py-1.5 text-sm font-semibold hover:bg-slate-50 sm:ml-auto">Manage room<span className="sr-only"> {room.name}</span></summary>
                        {canDown ? (
                          <form
                            className="mt-3 space-y-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void markDown(room);
                            }}
                          >
                            <label className="block text-sm font-medium">
                              Reason the room is down
                              <input
                                className={`${fieldClass} mt-1 w-full`}
                                value={reasons[room.id] ?? ""}
                                onChange={(event) =>
                                  setReasons((current) => ({ ...current, [room.id]: event.target.value }))
                                }
                                placeholder="Exam light failed (synthetic demo)"
                              />
                            </label>
                            <button type="submit" className={outlineButton} disabled={pending !== null}>
                              {pending === downKey ? "Marking down…" : "Mark down"}
                            </button>
                          </form>
                        ) : null}

                        {room.status === "down" ? (
                          <button
                            type="button"
                            className={`${blueButton} mt-3`}
                            disabled={pending !== null}
                            onClick={() => void markAvailable(room)}
                          >
                            {pending === availableKey ? "Marking available…" : "Mark available"}
                          </button>
                        ) : null}

                        {actionError?.key === downKey || (room.status === "down" && actionError?.key === availableKey) ? (
                          <p className="mt-2 text-sm" role="alert">
                            {actionError.message}
                          </p>
                        ) : null}
                      </details>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: RoomJson["status"] }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${STATUS_STYLES[status]}`}>
      {statusLabel(status)}
    </span>
  );
}
