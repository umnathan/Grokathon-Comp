"use client";

import { useCallback, useEffect, useState } from "react";

import { findMaizeLocation } from "@/lib/locations";
import { sendJson } from "./api-client";
import { formatWhen, statusLabel } from "./format";
import { useStaffLocation } from "./staff-location";

type RoomJson = {
  id: string;
  locationId: string;
  name: string;
  status: "available" | "occupied" | "cleaning" | "down";
  downReason: string | null;
  updatedAt: string;
};

const fieldClass =
  "rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]";
const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

export function RoomsView() {
  const { location } = useStaffLocation();
  const [rooms, setRooms] = useState<RoomJson[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  useEffect(() => {
    let ignore = false;

    async function load() {
      try {
        const response = await fetch("/api/rooms", { cache: "no-store" });
        const payload = (await response.json()) as { rooms?: RoomJson[]; message?: string };
        if (!response.ok || !payload.rooms) {
          throw new Error(payload.message ?? "Could not load rooms.");
        }
        if (!ignore) {
          setRooms(payload.rooms);
          setLoadError(null);
        }
      } catch (error) {
        if (!ignore) {
          setLoadError(error instanceof Error ? error.message : "Could not load rooms.");
        }
      }
    }

    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      ignore = true;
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

  const visibleRooms = (rooms ?? []).filter((room) => !location || room.locationId === location.id);

  return (
    <div>
      <h1 className="text-2xl font-semibold">Rooms</h1>
      <p className="mt-1 font-semibold">{location?.name.en ?? "All clinics"}</p>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#00274c]/80">
        Mark a room down when it cannot take a patient, and mark it available when
        it is ready again. A cleaning room can also be marked available. Call next
        uses the first available room by name at the selected clinic. This refreshes every 3 seconds.
      </p>
      <button
        type="button"
        className={`${blueButton} mt-4`}
        disabled={!location || pending !== null}
        onClick={() => void callNextPatient()}
      >
        {pending === "call-next" ? "Calling…" : location ? `Call next at ${location.name.en}` : "Call next"}
      </button>
      {actionError?.key === "call-next" ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}

      {!location ? <p className="mt-3 text-sm">Choose a clinic to call a patient or add a room.</p> : <form
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void addRoom();
        }}
      >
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
      </form>}
      {actionError?.key === "add" ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}

      {loadError ? (
        <p className="mt-4 rounded-xl border border-[#00274c]/20 bg-white px-4 py-3 text-sm" role="alert">
          {loadError}
        </p>
      ) : null}
      {rooms && visibleRooms.length === 0 ? <p className="mt-6 text-sm">No rooms at this clinic yet.</p> : null}

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleRooms.map((room) => {
          const canDown = room.status === "available" || room.status === "occupied" || room.status === "cleaning";
          const canAvailable = room.status === "down" || room.status === "cleaning";
          const downKey = `down:${room.id}`;
          const availableKey = `available:${room.id}`;
          return (
            <article key={room.id} className="rounded-2xl border border-[#00274c]/15 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold">{room.name}</h2>
                <StatusPill status={room.status} />
              </div>
              <p className="mt-1 text-sm">{findMaizeLocation(room.locationId)?.name.en}</p>
              <p className="mt-2 text-xs text-[#00274c]/60">Updated {formatWhen(room.updatedAt)} ET</p>
              {room.downReason ? (
                <p className="mt-3 text-sm leading-relaxed">
                  <span className="font-semibold">Reason. </span>
                  {room.downReason}
                </p>
              ) : null}

              {canDown ? (
                <form
                  className="mt-4 space-y-2"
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
                  <button type="submit" className={outlineButton} disabled={pending === downKey}>
                    {pending === downKey ? "Marking down…" : "Mark down"}
                  </button>
                </form>
              ) : null}

              {canAvailable ? (
                <button
                  type="button"
                  className={`${blueButton} mt-4`}
                  disabled={pending === availableKey}
                  onClick={() => void markAvailable(room)}
                >
                  {pending === availableKey ? "Marking available…" : "Mark available"}
                </button>
              ) : null}

              {actionError?.key === downKey || actionError?.key === availableKey ? (
                <p className="mt-2 text-sm" role="alert">
                  {actionError.message}
                </p>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: RoomJson["status"] }) {
  const tone =
    status === "available"
      ? "bg-[#ffcb05] text-[#00274c]"
      : status === "down"
        ? "bg-white text-[#00274c] ring-1 ring-[#00274c]"
        : "bg-[#00274c] text-[#ffcb05]";
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>
      {statusLabel(status)}
    </span>
  );
}
