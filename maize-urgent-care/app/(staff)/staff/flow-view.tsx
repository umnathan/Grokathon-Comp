"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { FlowPlan } from "@/lib/flow";

import { useStaffLocation } from "./staff-location";
import { EsiBadge } from "./ui";

export function FlowView() {
  const { location } = useStaffLocation();
  const [plan, setPlan] = useState<FlowPlan | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(`/api/staff/flow${location ? `?location=${location.id}` : ""}`, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as FlowPlan;
        if (!ignore) { setPlan(body); setFailed(false); }
      } catch {
        if (!ignore) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => { ignore = true; clearInterval(timer); };
  }, [location]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Flow optimizer</h1>
          <p className="mt-1 max-w-3xl text-sm text-[#00274c]/75">
            Every 5 seconds, and whenever someone checks in, is called, or a room or doctor changes, the optimizer searches possible call orders,
            simulates each one forward, and keeps the plan with the least urgency-weighted waiting. Safety rules are never traded away.
          </p>
        </div>
        <Link href="/staff/scenario" className="rounded-full border border-[#00274c]/30 bg-white px-4 py-2 text-sm font-semibold">Run the rush-hour drill</Link>
      </div>

      {failed ? <p className="mt-4 text-sm" role="status">Could not refresh the plan.</p> : null}
      {!plan && !failed ? <p className="mt-6 text-sm">Optimizing…</p> : null}

      {plan?.suggestions.length ? (
        <div className="mt-4 space-y-2">
          {plan.suggestions.map((s) => <p key={s.from} className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-950">⇄ <span className="font-semibold">Balance clinics:</span> {s.text}</p>)}
        </div>
      ) : null}

      <div className="mt-5 space-y-6">
        {plan?.clinics.map((clinic) => {
          const maxEta = Math.max(30, ...clinic.order.map((c) => c.etaMin));
          return (
            <section key={clinic.locationId} className="rounded-2xl border border-[#00274c]/15 bg-white p-5" aria-labelledby={`flow-${clinic.locationId}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id={`flow-${clinic.locationId}`} className="text-lg font-semibold">{clinic.name}</h2>
                <p className="text-xs text-[#00274c]/65">{clinic.doctorsOnDuty} {clinic.doctorsOnDuty === 1 ? "doctor" : "doctors"} on duty · {clinic.roomsInService} {clinic.roomsInService === 1 ? "room" : "rooms"} in service · walk-in wait ~{clinic.newArrivalWaitMin ?? "—"} min</p>
              </div>
              <p className="mt-1 text-sm">{clinic.summary}</p>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                <div className="rounded-xl bg-[#00274c] p-3 text-white"><dt className="text-xs text-[#ffcb05]">Less weighted waiting</dt><dd className="text-2xl font-semibold">{clinic.predicted.weightedSavedPct != null ? `${Math.max(0, clinic.predicted.weightedSavedPct)}%` : "—"}</dd></div>
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Projected wait · optimized</dt><dd className="text-2xl font-semibold">{clinic.predicted.avgWaitMin ?? "—"}{clinic.predicted.avgWaitMin != null ? " min" : ""}</dd></div>
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Projected wait · first-come</dt><dd className="text-2xl font-semibold">{clinic.predicted.firstComeAvgWaitMin ?? "—"}{clinic.predicted.firstComeAvgWaitMin != null ? " min" : ""}</dd></div>
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Plans compared</dt><dd className="text-2xl font-semibold">{clinic.search.plansEvaluated.toLocaleString()}</dd>
                  <dd className="text-[11px] text-[#00274c]/60">{clinic.search.method === "exhaustive" ? "every possible order (exact)" : clinic.search.method === "local_search" ? "local search from 4 starting plans" : "nothing to reorder"} · {clinic.search.ms} ms</dd></div>
              </dl>
              {clinic.order.length < clinic.waitingCount ? <p className="mt-2 text-xs">Plan covers {clinic.order.length} of {clinic.waitingCount} waiting visits.{clinic.waitingForMatchingDoctor ? ` ${clinic.waitingForMatchingDoctor} waiting for a matching doctor.` : ""}</p> : null}

              {clinic.next ? (
                <div className="mt-4 rounded-xl border border-[#ffcb05] bg-[#ffcb05]/10 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#00274c]/70">Next call and why</p>
                  <p className="mt-1 font-semibold">{clinic.next.name} → {clinic.next.roomName} with {clinic.next.doctorName}</p>
                  {clinic.next.holdReason ? <p className="mt-1 text-sm">{clinic.next.holdReason}.</p> : null}
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                    {clinic.next.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                    {clinic.next.runnerUp ? <li>Runner-up {clinic.next.runnerUp.name}: {clinic.next.runnerUp.why}.</li> : null}
                  </ul>
                </div>
              ) : null}

              {clinic.order.length ? (
                <ol className="mt-4 space-y-1.5" aria-label={`Predicted call order at ${clinic.name}`}>
                  {clinic.order.map((call, index) => (
                    <li key={call.patientId} className="grid grid-cols-[2rem_minmax(0,14rem)_minmax(0,1fr)_7rem] items-center gap-3 text-sm">
                      <span className="text-right font-semibold tabular-nums text-[#00274c]/60">#{index + 1}</span>
                      <Link href={`/staff/patients/${call.patientId}`} className="flex items-center gap-2 truncate hover:underline">
                        <EsiBadge level={call.esi} /><span className="truncate">{call.name}</span>
                      </Link>
                      <span className="relative h-5 rounded bg-slate-100" title={`Called in ~${call.etaMin} min · already waited ${call.waitedMin} min`}>
                        <span className="absolute inset-y-0 left-0 rounded-l bg-slate-300" style={{ width: `${Math.min(100, (call.waitedMin / (maxEta + 60)) * 100)}%` }} />
                        <span className="absolute inset-y-0 rounded-r bg-[#00274c]" style={{ left: `${Math.min(100, (call.waitedMin / (maxEta + 60)) * 100)}%`, width: `${Math.max(1, (call.etaMin / (maxEta + 60)) * 100)}%` }} />
                      </span>
                      <span className="text-xs text-[#00274c]/75">{call.etaMin ? `in ~${call.etaMin} min` : "now"} · {call.doctorName.replace(" (synthetic)", "")}</span>
                    </li>
                  ))}
                  <li className="pl-11 pt-1 text-[11px] text-[#00274c]/60"><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-slate-300 align-middle" /> already waited <span className="ml-3 mr-1 inline-block h-2 w-3 rounded-sm bg-[#00274c] align-middle" /> predicted additional wait</li>
                </ol>
              ) : null}
            </section>
          );
        })}
      </div>

      {plan ? (
        <details className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-5 text-sm">
          <summary className="cursor-pointer font-semibold">How the optimizer decides</summary>
          <div className="mt-3 space-y-3 text-[#00274c]/85">
            <p><span className="font-semibold">Hard rules first.</span> Unacknowledged red flags and ESI 1–2 are locked at the front in safety order. Only ESI 3–5 are ever reordered, and call-next on the server re-checks these rules.</p>
            <p><span className="font-semibold">Each candidate order is simulated.</span> Patients are assigned to a doctor who matches their care focus and the earliest free room ({plan.policy.roomTurnoverMinutes} min turnover). Visit lengths are medians from the last 7 days by ESI.</p>
            <p><span className="font-semibold">Cost of a plan</span> = Σ urgency weight × total wait (ESI 3 ×2, ESI 4 ×1.3, ESI 5 ×1) + {plan.policy.promisePenalty} × minutes past the quoted estimate + {plan.policy.starvationPenalty} × minutes past double it, so no one is starved to improve the average.</p>
            <p><span className="font-semibold">Search.</span> Up to {plan.policy.exhaustiveLimit} flexible patients: every order is tried, so the plan is exactly the best. Above that: four starting orders (priority, longest wait, shortest visit, ESI) are each improved by moving one patient at a time until nothing helps. The math decides; the text above explains it, and every change in the plan is written to the audit log.</p>
          </div>
        </details>
      ) : null}
    </div>
  );
}
