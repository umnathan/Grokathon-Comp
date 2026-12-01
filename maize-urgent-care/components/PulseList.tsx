"use client";

import { useEffect, useState } from "react";

type Item = {
  kind: string;
  issue: string;
  why_it_matters: string;
  recommended_action: string;
  approval_required: boolean;
  expected_benefit: string;
  task_id: string | null;
  task_status: string | null;
};

export function PulseList() {
  const [items, setItems] = useState<Item[]>([]);
  const [callNext, setCallNext] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  async function load() {
    const response = await fetch("/api/staff/pulse");
    if (!response.ok) return;
    const body = (await response.json()) as { items: Item[]; call_next_recommendation: string | null };
    setItems(body.items);
    setCallNext(body.call_next_recommendation);
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, []);

  async function decide(id: string, approve: boolean) {
    const response = await fetch(`/api/tasks/${id}/${approve ? "approve" : "reject"}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ note: approve ? "Approved by front desk (synthetic)." : "Rejected by front desk (synthetic)." }),
    });
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    setNotice(response.ok ? (approve ? "Approved." : "Rejected.") : body.message || "That did not work.");
    await load();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold text-[#00274c]">Clinic Pulse</h1>
      {callNext ? <p className="text-sm">Call next: {callNext}</p> : <p className="text-sm text-[#00274c]/70">No call-next recommendation yet.</p>}
      {notice ? <p className="rounded-2xl border bg-white px-4 py-3 text-sm">{notice}</p> : null}
      {items.length === 0 ? <p className="text-sm">Nothing needs attention.</p> : null}
      {items.map((item, index) => (
        <article key={`${item.kind}-${item.task_id ?? index}`} className="rounded-2xl border border-[#00274c]/15 bg-white p-4 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">{item.kind} · approval {item.approval_required ? "yes" : "no"} · automated</p>
          <h2 className="mt-1 text-lg font-semibold">{item.issue}</h2>
          <p className="mt-2"><span className="font-semibold">Why it matters. </span>{item.why_it_matters}</p>
          <p className="mt-1"><span className="font-semibold">Recommended action. </span>{item.recommended_action}</p>
          <p className="mt-1"><span className="font-semibold">Expected benefit. </span>{item.expected_benefit}</p>
          {item.task_id && item.task_status === "pending" ? (
            <div className="mt-3 flex gap-2">
              <button className="rounded-full bg-[#ffcb05] px-3 py-1 font-semibold text-[#00274c]" type="button" onClick={() => void decide(item.task_id!, true)}>Approve</button>
              <button className="rounded-full border border-[#00274c] px-3 py-1" type="button" onClick={() => void decide(item.task_id!, false)}>Reject</button>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
