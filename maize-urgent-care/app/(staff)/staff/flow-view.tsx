"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { FlowPlan } from "@/lib/flow";

import { useStaffLocation } from "./staff-location";
import { EsiBadge } from "./ui";
import { ReasoningPanel } from "./reasoning-panel";

export function FlowView({ embedded = false, refreshKey = 0 }: { embedded?: boolean; refreshKey?: number }) {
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
  }, [location, refreshKey]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {embedded ? null : <h1 className="text-2xl font-semibold">Flow optimizer</h1>}
          <p className="mt-1 max-w-3xl text-sm text-[#00274c]/75">
            The planner simulates different call orders every few seconds and chooses the one with the lowest weighted wait.
            Urgent patients and red flags always stay first.
          </p>
        </div>
        <Link href="/staff/scenario" className="rounded-full border border-[#00274c]/30 bg-white px-4 py-2 text-sm font-semibold">Run the rush-hour drill</Link>
      </div>

      {failed ? <p className="mt-4 text-sm" role="status">Could not refresh the plan.</p> : null}
      {!plan && !failed ? <p className="mt-6 text-sm">Optimizing…</p> : null}

      {plan?.suggestions.length ? (
        <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
          <p className="font-semibold">⇄ Send minor walk-ins to the shorter line</p>
          <ul className="mt-1 space-y-0.5">
            {plan.suggestions.map((s) => (
              <li key={s.from}>{s.fromName} ~{fmt(plan.clinics.find((c) => c.locationId === s.from)?.newArrivalWaitMin ?? 0)} → {s.toName} ~{fmt(plan.clinics.find((c) => c.locationId === s.to)?.newArrivalWaitMin ?? 0)} <span className="text-sky-800">(saves about {fmt(s.minutesSaved)})</span></li>
            ))}
          </ul>
        </div>
      ) : null}

      <ReasoningPanel plan={plan} locationId={location?.id ?? null} />

      <div className="mt-5 space-y-6">
        {plan?.clinics.map((clinic) => {
          const next = clinic.next;
          const comparable = clinic.search.flexiblePatients > 1;
          const saved = clinic.predicted.savedMin;
          const whyNext = next ? next.reasons.filter((r) => !r.startsWith("Compared all") && !r.startsWith("Searched")) : [];
          return (
            <section key={clinic.locationId} className="overflow-hidden rounded-2xl border border-[#00274c]/15 bg-white" aria-labelledby={`flow-${clinic.locationId}`}>
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#00274c]/10 bg-slate-50 px-5 py-3">
                <h2 id={`flow-${clinic.locationId}`} className="text-lg font-semibold">{clinic.name}</h2>
                <p className="text-xs text-[#00274c]/65">
                  {clinic.waitingCount} waiting · {clinic.doctorsOnDuty} {clinic.doctorsOnDuty === 1 ? "doctor" : "doctors"} · {clinic.roomsInService} {clinic.roomsInService === 1 ? "room" : "rooms"}
                </p>
              </header>

              {!clinic.order.length ? (
                <p className="px-5 py-4 text-sm text-[#00274c]/70">{clinic.summary}</p>
              ) : (
                <div className="p-5">
                  {clinic.order.length < clinic.waitingCount ? (
                    <p className="mb-3 text-xs text-[#00274c]/70">Plan covers {clinic.order.length} of {clinic.waitingCount} waiting visits.{clinic.waitingForMatchingDoctor ? ` ${clinic.waitingForMatchingDoctor} waiting for a matching doctor.` : ""}</p>
                  ) : null}
                  <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                    {next ? (
                      <div className="rounded-xl border-2 border-[#ffcb05] bg-[#ffcb05]/10 p-4">
                        <p className="text-xs font-bold uppercase tracking-wide text-[#00274c]/60">Next up</p>
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-lg font-semibold">
                          <Link href={`/staff/patients/${next.patientId}`} className="hover:underline">{next.name}</Link>
                          <EsiBadge level={next.esi} />
                        </p>
                        <p className="text-sm text-[#00274c]/75">
                          {next.roomName} · {short(next.doctorName)} · {next.holdReason ?? "Ready now"}
                        </p>
                        <p className="mt-3 text-xs font-semibold text-[#00274c]/60">Why this patient</p>
                        <ul className="mt-1 space-y-1 text-sm">
                          {whyNext.slice(0, 3).map((reason) => <li key={reason} className="flex gap-2"><span aria-hidden="true" className="text-[#00274c]/40">•</span>{reason}</li>)}
                          {next.runnerUp ? <li className="flex gap-2"><span aria-hidden="true" className="text-[#00274c]/40">•</span>Runner-up {short(next.runnerUp.name)}: {next.runnerUp.why}.</li> : null}
                        </ul>
                      </div>
                    ) : null}
                    <dl className="grid grid-cols-3 gap-2 text-center lg:grid-cols-1 lg:text-left">
                      <Stat label="Projected wait vs. first-come" value={!comparable ? "—" : saved && saved > 0 ? `${saved} min less` : "—"} note={!comparable ? "Needs 2+ flexible visits to compare" : clinic.predicted.weightedSavedPct && clinic.predicted.weightedSavedPct > 0 ? `${clinic.predicted.weightedSavedPct}% less urgency-weighted waiting` : "No projected improvement"} strong={Boolean(saved && saved > 0)} />
                      <Stat label="Plans compared" value={comparable ? clinic.search.plansEvaluated.toLocaleString() : "—"} note={comparable ? `${clinic.search.method === "exhaustive" ? "every possible order" : "smart search"} · ${clinic.search.ms} ms` : "Nothing to reorder"} />
                      <Stat label="Wait for a new walk-in" value={clinic.newArrivalWaitMin == null ? "—" : fmt(clinic.newArrivalWaitMin)} note="if a minor case arrived now" />
                    </dl>
                  </div>

                  <div className="mt-5 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <caption className="sr-only">Planned call order at {clinic.name}</caption>
                      <thead>
                        <tr className="border-b border-[#00274c]/10 text-xs text-[#00274c]/60">
                          <th className="py-2 pr-3 font-medium">#</th>
                          <th className="py-2 pr-3 font-medium">Patient</th>
                          <th className="py-2 pr-3 font-medium">Waited so far</th>
                          <th className="py-2 pr-3 font-medium">Called in</th>
                          <th className="py-2 pr-3 font-medium">Doctor · room</th>
                          <th className="py-2 font-medium">Why here</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clinic.order.map((call, index) => {
                          const tag = whyHere(call);
                          return (
                            <tr key={call.patientId} className={`border-b border-[#00274c]/5 ${index === 0 ? "bg-[#ffcb05]/10" : ""}`}>
                              <td className="py-2.5 pr-3 font-semibold tabular-nums text-[#00274c]/60">{index + 1}</td>
                              <td className="py-2.5 pr-3">
                                <Link href={`/staff/patients/${call.patientId}`} className="flex items-center gap-2 hover:underline">
                                  <EsiBadge level={call.esi} /><span className="font-medium">{short(call.name)}</span>
                                </Link>
                              </td>
                              <td className="py-2.5 pr-3 tabular-nums">{fmt(call.waitedMin)}</td>
                              <td className="py-2.5 pr-3 font-semibold tabular-nums">{call.blockedByFlag ? "After review" : call.etaMin ? fmt(call.etaMin) : "Now"}</td>
                              <td className="py-2.5 pr-3 text-[#00274c]/80">{short(call.doctorName)} · {call.roomName}</td>
                              <td className="py-2.5"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tag.tone}`}>{tag.text}</span></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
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

function short(name: string) {
  return name.replace(/\s*\(synthetic\)/i, "");
}

function fmt(minutes: number) {
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

function whyHere(call: FlowPlan["clinics"][number]["order"][number]) {
  if (call.blockedByFlag) return { text: "Red flag first", tone: "bg-red-100 text-red-800" };
  if (call.esi <= 2) return { text: "Urgent: always first", tone: "bg-orange-100 text-orange-900" };
  const quoted = call.estimateMin ?? 30;
  if (call.waitedMin > quoted) return { text: "Past quoted wait", tone: "bg-red-50 text-red-800" };
  if (call.waitedMin + call.etaMin > quoted) return { text: "Running late", tone: "bg-amber-50 text-amber-900" };
  return { text: "On time", tone: "bg-emerald-50 text-emerald-800" };
}

function Stat({ label, value, note, strong = false }: { label: string; value: string; note: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${strong ? "bg-[#00274c] text-white" : "bg-slate-50"}`}>
      <dt className={`text-xs ${strong ? "text-[#ffcb05]" : "text-[#00274c]/65"}`}>{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold">{value}</dd>
      <dd className={`text-[11px] ${strong ? "text-white/75" : "text-[#00274c]/60"}`}>{note}</dd>
    </div>
  );
}
