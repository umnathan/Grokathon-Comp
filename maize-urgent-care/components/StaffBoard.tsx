"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Patient = {
  id: string;
  visitId: string | null;
  name: string;
  status: string;
  esiLabel: string | null;
  esiSource: string | null;
  waitEstimateMin: number | null;
  roomName: string | null;
  providerName: string | null;
  unacknowledgedFlags: string[];
};
type Room = { id: string; name: string; status: string; downReason: string | null };
type Task = {
  id: string;
  title: string;
  rationale: string;
  recommendedAction: string;
  expectedBenefit: string;
  requiresApproval: boolean;
  patientName: string | null;
};
type Board = { patients: Patient[]; rooms: Room[]; providers: { id: string; name: string; status: string }[]; tasks: Task[] };

async function post(path: string, body?: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
  return { ok: response.ok, message: payload.message || (response.ok ? "Done." : payload.error || "That did not work.") };
}

export function StaffBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [notice, setNotice] = useState("");
  const [leftReason, setLeftReason] = useState("walked_out");
  const [roomName, setRoomName] = useState("");

  async function load() {
    const response = await fetch("/api/staff/board");
    if (response.ok) setBoard((await response.json()) as Board);
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, []);

  async function act(path: string, body?: unknown) {
    const result = await post(path, body);
    setNotice(result.message);
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-[#00274c]">Live board</h1>
        <p className="mt-1 text-sm text-[#00274c]/70">Queue priority is a staff aid, not a diagnosis.</p>
      </div>
      {notice ? <p className="rounded-2xl border border-[#00274c]/15 bg-white px-4 py-3 text-sm">{notice}</p> : null}
      <button className="rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-white" type="button" onClick={() => void act("/api/rooms/call-next")}>
        Call next
      </button>
      <section className="overflow-x-auto rounded-2xl border border-[#00274c]/15 bg-white">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-[#00274c]/60">
            <tr>
              <th className="px-4 py-3">Patient</th>
              <th>Status</th>
              <th>Queue</th>
              <th>Room</th>
              <th>Provider</th>
              <th className="px-4">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(board?.patients ?? []).map((patient) => (
              <tr key={patient.id} className="border-t border-[#00274c]/10 align-top">
                <td className="px-4 py-3">
                  <p className="font-semibold">{patient.name}</p>
                  {patient.unacknowledgedFlags.map((flag) => (
                    <button key={flag} className="mt-1 block text-left text-xs font-semibold text-red-800 underline" type="button" onClick={() => void act(`/api/staff/patients/${patient.id}/acknowledge-red-flag`, { flag, acknowledgedBy: "Front desk (synthetic)" })}>
                      Acknowledge {flag}
                    </button>
                  ))}
                </td>
                <td className="capitalize">{patient.status.replaceAll("_", " ")}</td>
                <td>
                  {patient.esiLabel ?? "—"}
                  {patient.waitEstimateMin != null ? <p className="text-xs">about {patient.waitEstimateMin} min</p> : null}
                </td>
                <td>{patient.roomName ?? "—"}</td>
                <td>{patient.providerName ?? "—"}</td>
                <td className="space-x-2 px-4 py-3">
                  {patient.visitId ? <Link className="text-[#00274c] underline" href={`/staff/visits/${patient.visitId}`}>Open</Link> : null}
                  {patient.status === "called" ? <button className="rounded-full border border-[#00274c] px-3 py-1" type="button" onClick={() => void act(`/api/staff/patients/${patient.id}/start`)}>Start</button> : null}
                  {patient.status === "in_progress" ? <button className="rounded-full border border-[#00274c] px-3 py-1" type="button" onClick={() => void act(`/api/staff/patients/${patient.id}/complete`)}>Complete</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="left-reason">Mark left</label>
        <select id="left-reason" className="rounded-xl border px-2 py-1" value={leftReason} onChange={(event) => setLeftReason(event.target.value)}>
          <option value="walked_out">walked out</option>
          <option value="no_show">no show</option>
          <option value="cancelled">cancelled</option>
          <option value="other">other</option>
        </select>
        <select className="rounded-xl border px-2 py-1" defaultValue="" onChange={(event) => {
          const id = event.target.value;
          if (!id) return;
          void act(`/api/staff/patients/${id}/left`, { leftReason });
          event.target.value = "";
        }}>
          <option value="">Choose a patient</option>
          {(board?.patients ?? []).map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
        </select>
      </div>
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-4">
        <h2 className="text-xl font-semibold text-[#00274c]">Approvals</h2>
        {(board?.tasks ?? []).length === 0 ? <p className="mt-2 text-sm">No pending tasks.</p> : null}
        <ul className="mt-3 space-y-3">
          {(board?.tasks ?? []).map((task) => (
            <li key={task.id} className="rounded-xl bg-[#ffcb05]/20 p-3 text-sm">
              <p className="font-semibold">{task.title}</p>
              <p className="mt-1">{task.rationale}</p>
              <p className="mt-1">Action: {task.recommendedAction}</p>
              <p>Benefit: {task.expectedBenefit}</p>
              <p className="mt-1 text-xs">Approval required: {task.requiresApproval ? "yes" : "no"}{task.patientName ? ` · ${task.patientName}` : ""}</p>
              <div className="mt-2 flex gap-2">
                <button className="rounded-full bg-[#00274c] px-3 py-1 text-white" type="button" onClick={() => void act(`/api/tasks/${task.id}/approve`, { note: "Approved by front desk (synthetic)." })}>Approve</button>
                <button className="rounded-full border border-[#00274c] px-3 py-1" type="button" onClick={() => void act(`/api/tasks/${task.id}/reject`, { note: "Rejected by front desk (synthetic)." })}>Reject</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-4">
        <h2 className="text-xl font-semibold text-[#00274c]">Rooms</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {(board?.rooms ?? []).map((room) => (
            <li key={room.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{room.name} · {room.status}{room.downReason ? ` · ${room.downReason}` : ""}</span>
              <span className="flex gap-2">
                {room.status !== "down" && room.status !== "occupied" ? <button className="rounded-full border px-3 py-1" type="button" onClick={() => void fetch(`/api/rooms/${room.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "down", downReason: "Marked down by staff (synthetic demo)" }) }).then(() => load())}>Mark down</button> : null}
                {room.status === "down" || room.status === "cleaning" ? <button className="rounded-full border px-3 py-1" type="button" onClick={() => void fetch(`/api/rooms/${room.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "available" }) }).then(() => load())}>Mark available</button> : null}
              </span>
            </li>
          ))}
        </ul>
        <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); void fetch("/api/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: roomName }) }).then(() => { setRoomName(""); return load(); }); }}>
          <input value={roomName} onChange={(event) => setRoomName(event.target.value)} placeholder="Room 4" className="flex-1 rounded-xl border px-3 py-2" />
          <button className="rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-white" type="submit" disabled={!roomName.trim()}>Add room</button>
        </form>
      </section>
    </div>
  );
}
