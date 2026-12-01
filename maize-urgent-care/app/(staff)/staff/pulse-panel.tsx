"use client";

import { useEffect, useState } from "react";

import { sendJson } from "./api-client";

type Pulse = {
  active: boolean;
  eventType?: string;
  issue?: string;
  whyItMatters?: string;
  recommendedAction?: string;
  approvalNeeded?: boolean;
  expectedBenefit?: string;
  taskId?: string | null;
};

const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

export function PulsePanel() {
  const [pulse, setPulse] = useState<Pulse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    async function load() {
      const response = await fetch("/api/staff/pulse", { cache: "no-store" });
      const body = (await response.json()) as Pulse & { message?: string };
      if (ignore) return;
      if (!response.ok) {
        setError(body.message ?? "Could not load Clinic Pulse.");
        return;
      }
      setPulse(body);
      setError(null);
    }
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [pending]);

  async function decide(decision: "approve" | "reject") {
    if (!pulse?.taskId) return;
    setPending(decision);
    setError(null);
    try {
      await sendJson(`/api/tasks/${pulse.taskId}/${decision}`, "POST", {
        note: "Front desk (synthetic).",
        decidedBy: "Front desk (synthetic)",
      });
    } catch (action) {
      setError(action instanceof Error ? action.message : "That decision did not apply.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">Clinic Pulse</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#00274c]/80">
        The latest scenario: what happened, why it matters, and whether staff still have to approve it.
      </p>
      {error ? (
        <p className="mt-4 text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {!pulse?.active ? (
        <p className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-6 text-sm">
          Nothing is waiting on Clinic Pulse.
        </p>
      ) : (
        <article className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">
            {pulse.eventType}
          </p>
          <h2 className="mt-2 text-xl font-semibold">{pulse.issue}</h2>
          <p className="mt-3 text-sm">
            <span className="font-semibold">Why it matters. </span>
            {pulse.whyItMatters}
          </p>
          <p className="mt-2 text-sm">
            <span className="font-semibold">Recommended action. </span>
            {pulse.recommendedAction}
          </p>
          <p className="mt-2 text-sm">
            <span className="font-semibold">Expected benefit. </span>
            {pulse.expectedBenefit}
          </p>
          <p className="mt-2 text-sm">
            <span className="font-semibold">Approval needed. </span>
            {pulse.approvalNeeded ? "Yes" : "No"}
          </p>
          {pulse.taskId ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={blueButton} disabled={pending !== null} onClick={() => void decide("approve")}>
                {pending === "approve" ? "Approving…" : "Approve"}
              </button>
              <button type="button" className={outlineButton} disabled={pending !== null} onClick={() => void decide("reject")}>
                {pending === "reject" ? "Rejecting…" : "Reject"}
              </button>
            </div>
          ) : null}
        </article>
      )}
    </div>
  );
}
