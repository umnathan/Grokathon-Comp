"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

type Visit = {
  id: string;
  patientId: string;
  avsDraft: string | null;
  avsFinal: string | null;
  avsApprovedAt: string | null;
  followUpSuggestedAt: string | null;
  followUpBookedAt: string | null;
  patient: {
    name: string;
    status: string;
    symptoms: string;
    bodyArea: string | null;
    esiLevel: number | null;
    esiLabel: string | null;
    triageReason: string | null;
    redFlagAcks: { flag: string; acknowledgedAt: string | null }[];
    tasks: { id: string; status: string; title: string }[];
  };
};

export default function VisitPage() {
  const params = useParams<{ id: string }>();
  const [visit, setVisit] = useState<Visit | null>(null);
  const [draft, setDraft] = useState("");
  const [level, setLevel] = useState("3");
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await fetch(`/api/visits/${params.id}`);
    if (!response.ok) {
      setNotice("Visit not found.");
      return;
    }
    const next = (await response.json()) as Visit;
    setVisit(next);
    setDraft(next.avsDraft ?? "");
    if (next.patient.esiLevel) setLevel(String(next.patient.esiLevel));
  }

  useEffect(() => {
    void load();
  }, [params.id]);

  async function post(path: string, body?: unknown) {
    const response = await fetch(path, {
      method: path.includes("/visits/") ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const payload = (await response.json().catch(() => ({}))) as { message?: string };
    setNotice(response.ok ? "Saved." : payload.message || "That did not work.");
    await load();
  }

  if (!visit) return <p>{notice || "Loading visit…"}</p>;

  return (
    <div className="space-y-4">
      <Link className="text-sm text-[#00274c] underline" href="/staff/board">Back to the board</Link>
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-6">
        <h1 className="text-3xl font-semibold text-[#00274c]">{visit.patient.name}</h1>
        <p className="mt-2 capitalize">{visit.patient.status.replaceAll("_", " ")} · {visit.patient.esiLabel ?? "No queue label"}</p>
        <p className="mt-3">{visit.patient.symptoms}</p>
        <p className="text-sm text-[#00274c]/70">Body area: {visit.patient.bodyArea ?? "not set"}</p>
        {visit.patient.triageReason ? <p className="mt-2 text-sm">{visit.patient.triageReason}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="esi">Queue priority</label>
          <select id="esi" value={level} onChange={(event) => setLevel(event.target.value)} className="rounded-xl border px-2 py-1">
            {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <button className="rounded-full border border-[#00274c] px-3 py-1" type="button" onClick={() => void post(`/api/staff/patients/${visit.patientId}/override-esi`, { esiLevel: Number(level) })}>Save override</button>
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          {visit.patient.redFlagAcks.map((flag) => (
            <li key={flag.flag}>
              {flag.flag}{" "}
              {flag.acknowledgedAt ? "(acknowledged)" : (
                <button className="underline" type="button" onClick={() => void post(`/api/staff/patients/${visit.patientId}/acknowledge-red-flag`, { flag: flag.flag, acknowledgedBy: "Front desk (synthetic)" })}>Acknowledge</button>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex gap-2">
          {visit.patient.status === "called" ? <button className="rounded-full bg-[#00274c] px-4 py-2 text-sm text-white" type="button" onClick={() => void post(`/api/staff/patients/${visit.patientId}/start`)}>Start visit</button> : null}
          {visit.patient.status === "in_progress" ? <button className="rounded-full bg-[#00274c] px-4 py-2 text-sm text-white" type="button" onClick={() => void post(`/api/staff/patients/${visit.patientId}/complete`)}>Complete visit</button> : null}
        </div>
        {notice ? <p className="mt-3 text-sm">{notice}</p> : null}
      </section>
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-6">
        <h2 className="text-xl font-semibold">After-visit summary</h2>
        <textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={5} disabled={Boolean(visit.avsApprovedAt)} className="mt-3 w-full rounded-xl border px-3 py-2" />
        {!visit.avsApprovedAt && visit.avsDraft ? (
          <button className="mt-2 rounded-full border px-3 py-1 text-sm" type="button" onClick={() => void post(`/api/visits/${visit.id}`, { avs_draft: draft })}>Save edit</button>
        ) : null}
        {visit.avsFinal ? <p className="mt-3 text-sm">Published: {visit.avsFinal}</p> : null}
        <ul className="mt-4 space-y-2 text-sm">
          {visit.patient.tasks.filter((task) => task.status === "pending").map((task) => (
            <li key={task.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{task.title}</span>
              <span className="flex gap-2">
                <button className="rounded-full bg-[#ffcb05] px-3 py-1" type="button" onClick={() => void post(`/api/tasks/${task.id}/approve`, { note: "Approved by front desk (synthetic)." })}>Approve</button>
                <button className="rounded-full border px-3 py-1" type="button" onClick={() => void post(`/api/tasks/${task.id}/reject`, { note: "Rejected by front desk (synthetic)." })}>Reject</button>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
