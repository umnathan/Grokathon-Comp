"use client";

import { useEffect, useState } from "react";
import { useStaffLocation } from "@/app/(staff)/staff/staff-location";
import { findMaizeLocation } from "@/lib/locations";

type Item = {
  kind: string;
  location_id: string | null;
  issue: string;
  why_it_matters: string;
  recommended_action: string;
  approval_required: boolean;
  expected_benefit: string;
  task_id: string | null;
  task_status: string | null;
  task_type: string | null;
};

const DECIDABLE_TASKS = ["publish_avs", "book_followup", "reassign_provider", "escalate_beyond_notify"];

export function PulseList() {
  const { location, selection } = useStaffLocation();
  const [pulse, setPulse] = useState<{ selection: string; items: Item[]; recommendation: string | null } | null>(null);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch(location ? `/api/staff/pulse?location=${location.id}` : "/api/staff/pulse", {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as { items: Item[]; call_next_recommendation: string | null };
        if (!controller.signal.aborted) {
          setPulse({ selection, items: body.items, recommendation: body.call_next_recommendation });
          setLoadError("");
        }
      } catch {
        if (!controller.signal.aborted) setLoadError("Could not refresh Clinic Pulse.");
      } finally {
        loading = false;
      }
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [location, selection, revision]);

  async function decide(id: string, approve: boolean) {
    setPending(true);
    try {
      const response = await fetch(`/api/tasks/${id}/${approve ? "approve" : "reject"}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ note: approve ? "Approved by front desk (synthetic)." : "Rejected by front desk (synthetic)." }),
    });
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      setNotice(response.ok ? (approve ? "Approved." : "Rejected.") : body.message || "That did not work.");
      if (response.ok) setPulse((current) => current ? { ...current, items: current.items.filter((item) => item.task_id !== id) } : current);
    } catch {
      setNotice("Could not save the decision.");
    } finally {
      setPending(false);
      setRevision((current) => current + 1);
    }
  }

  const scopedPulse = pulse?.selection === selection ? pulse : null;
  const items = scopedPulse?.items ?? [];
  const approvalCount = items.filter((item) => item.approval_required && item.task_status === "pending").length;
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold text-[#00274c]">Clinic Pulse</h1>
      <p className="text-sm text-[#00274c]/75">{location?.name.en ?? "All clinics"}{scopedPulse ? ` · ${approvalCount} awaiting approval` : ""}</p>
      {scopedPulse?.recommendation ? <p className="text-sm">Call next: {scopedPulse.recommendation}</p> : null}
      {notice ? <p role="status" className="rounded-2xl border bg-white px-4 py-3 text-sm">{notice}</p> : null}
      {loadError ? <p role="alert" className="text-sm">{loadError}</p> : null}
      {!scopedPulse && !loadError ? <p className="text-sm">Loading Clinic Pulse…</p> : null}
      {scopedPulse && items.length === 0 ? <p className="text-sm">Nothing needs attention in this workspace.</p> : null}
      {items.map((item, index) => (
        <article key={`${item.kind}-${item.task_id ?? index}`} className="rounded-2xl border border-[#00274c]/15 bg-white p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span>{findMaizeLocation(item.location_id)?.name.en ?? "Clinic not recorded"}</span>
            <span className="text-[#00274c]/70">{item.kind.replace(/[._]/g, " ")}</span>
            {item.approval_required && item.task_status === "pending" ? <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-900">Awaiting approval</span> : null}
          </div>
          <h2 className="mt-1 text-lg font-semibold">{item.issue}</h2>
          <p className="mt-2"><span className="font-semibold">Why it matters. </span>{item.why_it_matters}</p>
          <p className="mt-1"><span className="font-semibold">Recommended action. </span>{item.recommended_action}</p>
          <p className="mt-1"><span className="font-semibold">Expected benefit. </span>{item.expected_benefit}</p>
          {item.task_id && item.task_status === "pending" && DECIDABLE_TASKS.includes(item.task_type ?? "") ? (
            <div className="mt-3 flex gap-2">
              <button className="rounded-full bg-[#ffcb05] px-3 py-1 font-semibold text-[#00274c] disabled:opacity-60" type="button" disabled={pending || Boolean(loadError)} onClick={() => void decide(item.task_id!, true)}>Approve</button>
              <button className="rounded-full border border-[#00274c] px-3 py-1 disabled:opacity-60" type="button" disabled={pending || Boolean(loadError)} onClick={() => void decide(item.task_id!, false)}>Reject</button>
            </div>
          ) : item.task_status === "pending" ? (
            <p className="mt-3 text-xs text-[#00274c]/75">This task can’t be decided from Clinic Pulse.</p>
          ) : null}
        </article>
      ))}
    </div>
  );
}
