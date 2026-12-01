import { useEffect, useState } from "react";

import type { StaffEventJson, StaffPatientResponse } from "@/lib/staff/boardOrder";

import { formatClock } from "./format";

const milestones: Readonly<Record<string, string>> = {
  "patient.checked_in": "Check-in received",
  "triage.written": "Triage result recorded",
  "patient.escalated": "Visit flagged for staff review",
  "patient.called": "Patient called",
  "visit.started": "Visit started",
  "visit.completed": "Visit completed",
  "avs.drafted": "After-visit summary drafted",
  "avs.approved": "After-visit summary published",
  "patient.left": "Visit ended before completion",
};

const sources: Readonly<Record<string, string>> = {
  patient: "Patient",
  staff: "Staff",
  grok_comp_bot_1: "Grok · Triage",
  grok_comp_bot_2: "Grok · Discharge",
  system: "System",
};

function eventSource(event: StaffEventJson) {
  if (event.actor === "system" && (event.type === "triage.written" || event.type === "avs.drafted")) {
    return "App fallback";
  }
  return sources[event.actor] ?? event.actor;
}

export function WorkflowTimeline({ events, status }: { events: StaffEventJson[]; status: string }) {
  const steps = events.filter((event) => Object.hasOwn(milestones, event.type));
  const pending = status === "triaging" && !steps.some((event) => event.type === "triage.written")
    ? "Waiting for a triage result."
    : status === "completed" &&
        steps.some((event) => event.type === "visit.completed") &&
        !steps.some((event) => event.type === "avs.drafted" || event.type === "avs.approved")
      ? "Waiting for the after-visit summary draft."
      : null;

  return (
    <div className="space-y-2 text-sm">
      {steps.length ? (
        <ol className="divide-y divide-[#00274c]/10">
          {steps.map((event) => {
            const fromGrok = event.actor === "grok_comp_bot_1" || event.actor === "grok_comp_bot_2";
            const label = event.type === "patient.called" && event.providerId
              ? "Patient called and provider assigned"
              : milestones[event.type];
            return (
              <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5">
                <span className="font-medium">{label}</span>
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
                  <span className={fromGrok ? "rounded-full bg-[#ffcb05] px-2 py-0.5 font-semibold" : "font-medium text-[#00274c]/75"}>
                    {eventSource(event)}
                  </span>
                  <time className="tabular-nums text-[#00274c]/75" dateTime={event.occurredAt}>
                    {formatClock(event.occurredAt)} ET
                  </time>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-[#00274c]/75">No workflow steps recorded yet.</p>
      )}
      {pending ? <p className="text-[#00274c]/75" role="status">{pending}</p> : null}
    </div>
  );
}

export function BoardWorkflowTimeline({ patientId, reloadToken }: { patientId: string; reloadToken: number }) {
  const [open, setOpen] = useState(false);

  return (
    <details
      name="board-workflow"
      className="mt-2"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="w-fit cursor-pointer rounded-sm py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2">
        Workflow timeline
      </summary>
      {open ? <LiveWorkflowTimeline patientId={patientId} reloadToken={reloadToken} /> : null}
    </details>
  );
}

function LiveWorkflowTimeline({ patientId, reloadToken }: { patientId: string; reloadToken: number }) {
  const [detail, setDetail] = useState<StaffPatientResponse | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;

    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch(`/api/staff/patients/${encodeURIComponent(patientId)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Workflow history unavailable");
        const payload = (await response.json()) as StaffPatientResponse;
        if (!controller.signal.aborted) {
          setDetail(payload);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        loading = false;
      }
    }

    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [patientId, reloadToken]);

  return (
    <div className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-[#00274c]">
      {error ? (
        <p className="text-sm" role="status">
          {detail ? "Couldn’t refresh the timeline. Showing the last loaded steps." : "Couldn’t load the timeline. Retrying automatically."}
        </p>
      ) : null}
      {!detail && !error ? <p className="text-sm" role="status">Loading workflow timeline…</p> : null}
      {detail ? <WorkflowTimeline events={detail.events} status={detail.patient.status} /> : null}
    </div>
  );
}
