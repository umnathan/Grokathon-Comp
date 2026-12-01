"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { Insights } from "@/lib/staff/insights";

import { sendJson } from "./api-client";
import { formatClock } from "./format";
import { useStaffLocation } from "./staff-location";

const NAVY = "#00274c";

function fmtMin(value: number | null) {
  if (value == null) return "—";
  if (value < 1) return "<1 min";
  if (value >= 90) return `${Math.floor(value / 60)} h ${Math.round(value % 60)} min`;
  return `${Math.round(value)} min`;
}

function Tile({ label, value, note, tone = "plain" }: { label: string; value: string; note?: string; tone?: "plain" | "hero" | "good" }) {
  const styles = tone === "hero" ? "bg-[#00274c] text-white border-[#00274c]" : tone === "good" ? "bg-emerald-50 border-emerald-200" : "bg-white border-[#00274c]/15";
  return (
    <div className={`rounded-2xl border p-4 ${styles}`}>
      <p className={`text-xs font-medium ${tone === "hero" ? "text-[#ffcb05]" : "text-[#00274c]/70"}`}>{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      {note ? <p className={`mt-1 text-xs ${tone === "hero" ? "text-white/75" : "text-[#00274c]/60"}`}>{note}</p> : null}
    </div>
  );
}

/** Single-series horizontal bars: one hue, direct value labels, hover title. */
function HBars({ rows, unit = "" }: { rows: { label: string; value: number; hint?: string }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[7.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm" title={`${row.label}: ${row.value}${unit}${row.hint ? ` · ${row.hint}` : ""}`}>
          <span className="truncate text-[#00274c]/80">{row.label}</span>
          <span className="h-3 rounded-r bg-slate-100">
            <span className="block h-3 rounded-r" style={{ width: `${(row.value / max) * 100}%`, background: NAVY, minWidth: row.value ? 4 : 0 }} />
          </span>
          <span className="text-right font-semibold tabular-nums">{row.value}{unit}</span>
        </li>
      ))}
    </ul>
  );
}

/** Arrivals per hour: single-hue columns with a hover tooltip and a baseline. */
function Columns({ rows }: { rows: { hourStart: string; count: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div>
      <div className="relative flex h-40 items-end gap-1.5 border-b border-[#00274c]/20" onMouseLeave={() => setHover(null)}>
        {rows.map((row, i) => (
          <button
            key={row.hourStart}
            type="button"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            aria-label={`${formatClock(row.hourStart)}: ${row.count} arrivals`}
            className="group relative flex h-full flex-1 cursor-default items-end"
          >
            <span className="w-full rounded-t-[4px] transition-opacity" style={{ height: `${(row.count / max) * 100}%`, minHeight: row.count ? 4 : 0, background: NAVY, opacity: hover == null || hover === i ? 1 : 0.45 }} />
            {hover === i ? (
              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg bg-white px-2 py-1 text-xs shadow-md ring-1 ring-[#00274c]/15">
                <span className="font-semibold">{row.count}</span> arrivals · {formatClock(row.hourStart).replace(/:\d\d(?=\s)/, "")}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-[#00274c]/60">
        <span>{rows[0] ? formatClock(rows[0].hourStart).replace(/:\d\d(?=\s)/, "") : ""}</span>
        <span>now</span>
      </div>
    </div>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#00274c]/15 bg-white p-5">
      <h2 className="font-semibold">{title}</h2>
      {subtitle ? <p className="mt-0.5 text-xs text-[#00274c]/65">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function InsightsView() {
  const { location } = useStaffLocation();
  const [data, setData] = useState<Insights | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [seeding, setSeeding] = useState<"idle" | "busy" | "done" | "error">("idle");

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(`/api/staff/insights${location ? `?location=${location.id}` : ""}`, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as Insights;
        if (!ignore) { setData(body); setFailed(false); }
      } catch {
        if (!ignore) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 15000);
    return () => { ignore = true; clearInterval(timer); };
  }, [location, reload]);

  async function loadHistory() {
    setSeeding("busy");
    try {
      await sendJson("/api/staff/demo-history", "POST", {});
      setSeeding("done");
      setReload((v) => v + 1);
    } catch {
      setSeeding("error");
    }
  }

  const d = data;
  const leftTotal = d ? Object.values(d.patients.left).reduce((a, b) => a + b, 0) : 0;
  const hoursSaved = d ? Math.round((d.automation.minutesSaved / 60) * 10) / 10 : null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Insights</h1>
          <p className="mt-1 text-sm text-[#00274c]/75">
            <span className="font-semibold text-[#00274c]">{location?.name.en ?? "All clinics"}</span> · last 24 hours · synthetic demo data
            {d ? ` · updated ${formatClock(d.generatedAt)} ET` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {seeding === "done" ? <span className="text-xs text-emerald-800">Sample history loaded</span> : null}
          {seeding === "error" ? <span className="text-xs text-red-800">Could not load sample history</span> : null}
          <button type="button" onClick={() => void loadHistory()} disabled={seeding === "busy"}
            className="cursor-pointer rounded-full border border-[#00274c]/30 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
            title="Adds earlier synthetic visits from today so the charts have data. Safe to click more than once.">
            {seeding === "busy" ? "Loading…" : "Load sample history"}
          </button>
        </div>
      </div>

      {failed ? <p className="mt-4 text-sm" role="status">Could not refresh insights.</p> : null}
      {!d && !failed ? <p className="mt-6 text-sm">Loading insights…</p> : null}

      {d ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile tone="hero" label="Front-desk time saved by Grok" value={hoursSaved == null ? "—" : `${hoursSaved} h`}
              note={`${d.automation.automatedActions} automated actions · ${d.automation.share ?? "—"}% of all actions`} />
            <Tile label="Patients checked in" value={String(d.patients.checkedIn)} note={`${d.patients.completed} completed · ${d.patients.inClinic} in clinic · ${leftTotal} left`} />
            <Tile label="Median door-to-room" value={fmtMin(d.times.medianDoorToRoomMin)} note={`median stay ${fmtMin(d.times.medianLengthOfStayMin)}`} />
            <Tile tone="good" label="Staff agreed with Grok’s triage" value={d.triage.agreementRate == null ? "—" : `${d.triage.agreementRate}%`}
              note={`${d.triage.overridden} of ${d.triage.triaged} ESI levels changed by staff`} />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Panel title="Arrivals per hour" subtitle="Check-ins over the last 12 hours">
              <Columns rows={d.arrivalsByHour} />
            </Panel>
            <Panel title="Urgency mix" subtitle="Patients by ESI level (1 = most urgent)">
              <HBars rows={d.triage.esiMix.map((row) => ({ label: `ESI ${row.level}`, value: row.count }))} />
            </Panel>
            <Panel title="Who set the ESI level" subtitle="Grok (live webhook), local fallback, or staff override">
              <HBars rows={[
                { label: "Grok", value: d.triage.source.bot },
                { label: "Fallback rules", value: d.triage.source.fallback, hint: "webhook unset or failed" },
                { label: "Staff override", value: d.triage.source.staff },
              ]} />
            </Panel>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Panel title="Safety response" subtitle="How fast red flags get a human">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Median time to acknowledge</dt><dd className="mt-1 text-xl font-semibold">{fmtMin(d.times.medianRedFlagAckMin)}</dd></div>
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Median staff reply to a message</dt><dd className="mt-1 text-xl font-semibold">{fmtMin(d.times.medianStaffReplyMin)}</dd></div>
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Patient messages</dt><dd className="mt-1 text-xl font-semibold">{d.messages.fromPatients}</dd></div>
                <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-[#00274c]/65">Answered instantly by Grok</dt><dd className="mt-1 text-xl font-semibold">{d.messages.autoReplies}</dd></div>
              </dl>
            </Panel>
            <Panel title="Grok proposals" subtitle="Care-changing actions need a human">
              <HBars rows={[
                { label: "Approved", value: d.approvals.approved },
                { label: "Rejected", value: d.approvals.rejected },
                { label: "Waiting", value: d.approvals.pending },
              ]} />
              <p className="mt-3 text-xs text-[#00274c]/65">Approval rate {d.approvals.approvalRate == null ? "—" : `${d.approvals.approvalRate}%`} of decided proposals.</p>
            </Panel>
            <Panel title="Patient feedback" subtitle={`${d.feedback.responses} ${d.feedback.responses === 1 ? "response" : "responses"} · average out of 5`}>
              {d.feedback.responses ? (
                <HBars rows={[
                  { label: "Overall", value: d.feedback.overall ?? 0 },
                  { label: "Waiting time", value: d.feedback.wait ?? 0 },
                  { label: "Communication", value: d.feedback.communication ?? 0 },
                ]} unit="/5" />
              ) : <p className="text-sm text-[#00274c]/65">No ratings yet. Patients rate their visit from the visit page after discharge.</p>}
            </Panel>
          </div>

          <section className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#ffcb05] bg-white p-5">
            <div>
              <h2 className="font-semibold">🧠 Flow optimizer, right now</h2>
              <p className="mt-0.5 text-sm text-[#00274c]/75">
                {d.flow.waiting
                  ? `${d.flow.waiting} waiting · compared ${d.flow.plansEvaluated.toLocaleString()} call orders · predicted average wait ${d.flow.optimizedAvgWaitMin} min vs ${d.flow.firstComeAvgWaitMin} min first-come`
                  : "No one is waiting, so there is nothing to optimize."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {d.flow.bestClinicSavedPct ? <p className="text-3xl font-semibold text-emerald-700">−{d.flow.bestClinicSavedPct}%<span className="block text-xs font-medium text-[#00274c]/65">weighted waiting, best clinic</span></p> : null}
              <Link href="/staff/board?view=flow" className="rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05]">Open Flow</Link>
            </div>
          </section>

          <details className="mt-4 rounded-2xl border border-[#00274c]/15 bg-white p-4 text-sm">
            <summary className="cursor-pointer font-semibold">How “time saved” is estimated</summary>
            <p className="mt-2 text-[#00274c]/75">Each automated action is counted at the minutes a front-desk person would otherwise spend on it. These are planning assumptions, not measurements.</p>
            <table className="mt-3 w-full max-w-md text-left text-sm">
              <thead><tr className="text-xs text-[#00274c]/65"><th className="py-1 font-medium">Action</th><th className="py-1 text-right font-medium">Minutes</th></tr></thead>
              <tbody>
                {Object.entries(d.automation.assumptions).map(([type, minutes]) => (
                  <tr key={type} className="border-t border-[#00274c]/10"><td className="py-1">{type.replace(/[._]/g, " ")}</td><td className="py-1 text-right tabular-nums">{minutes}</td></tr>
                ))}
                <tr className="border-t border-[#00274c]/10"><td className="py-1">Grok message auto-reply</td><td className="py-1 text-right tabular-nums">1</td></tr>
              </tbody>
            </table>
          </details>
        </>
      ) : null}
    </div>
  );
}
