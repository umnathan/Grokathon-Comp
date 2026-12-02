"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { FlowPlan, TraceStep } from "@/lib/flow";

import { formatClock } from "./format";
import { actorLabel, describeEvent, type FeedEvent } from "./ui";

const OPEN_KEY = "maize-reasoning-open";

const KIND: Record<TraceStep["kind"], { label: string; tone: string }> = {
  read: { label: "READ", tone: "bg-slate-100 text-slate-700" },
  rule: { label: "SAFETY", tone: "bg-red-50 text-red-800" },
  search: { label: "SEARCH", tone: "bg-sky-50 text-sky-900" },
  improve: { label: "IMPROVE", tone: "bg-emerald-50 text-emerald-800" },
  compare: { label: "COMPARE", tone: "bg-violet-50 text-violet-900" },
  decide: { label: "DECIDE", tone: "bg-[#ffcb05]/40 text-[#00274c]" },
  check: { label: "CHECK", tone: "bg-emerald-100 text-emerald-900" },
};

type AgentEvent = FeedEvent & { patientId?: string | null };
const AGENTS = new Set(["grok_comp_bot_1", "grok_comp_bot_2", "system"]);
/** Rows written by the drills and sample history, not by Grok. */
const isDemo = (event: AgentEvent) => event.type !== "flow.plan_updated" && /^pat_(hist|rush)_/.test(event.patientId ?? "");

/**
 * The optimizer's real steps on its latest re-plan, plus the live messages
 * from Grok (or its local fallback), with the raw data behind each, so staff
 * can verify a decision before acting on it.
 */
export function ReasoningPanel({ plan, locationId }: { plan: FlowPlan | null; locationId: string | null }) {
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [frozen, setFrozen] = useState<FlowPlan | null>(null);
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const lastTrace = useRef("");

  useEffect(() => {
    try { setOpen(localStorage.getItem(OPEN_KEY) === "1"); } catch {}
  }, []);
  function toggle() {
    setOpen((value) => {
      try { localStorage.setItem(OPEN_KEY, value ? "0" : "1"); } catch {}
      return !value;
    });
  }

  const shown = paused ? frozen : plan;
  const clinics = (shown?.clinics ?? []).filter((c) => !locationId || c.locationId === locationId);
  const busiest = [...clinics].sort((a, b) => b.order.length - a.order.length)[0];
  const clinic = clinics.find((c) => c.locationId === clinicId) ?? busiest;
  const steps = clinic?.trace ?? [];

  // Replay the steps one by one whenever the plan's reasoning changes.
  const traceKey = steps.map((s) => s.text).join("|");
  useEffect(() => {
    if (!open) return;
    if (traceKey === lastTrace.current) return;
    lastTrace.current = traceKey;
    setRevealed(0);
    let n = 0;
    const timer = setInterval(() => {
      n += 1;
      setRevealed(n);
      if (n >= steps.length) clearInterval(timer);
    }, 90);
    return () => clearInterval(timer);
  }, [traceKey, open, steps.length]);

  useEffect(() => {
    if (!open || paused) return;
    let ignore = false;
    async function load() {
      try {
        const response = await fetch("/api/staff/events", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { events: AgentEvent[] };
        if (!ignore) setEvents(body.events.filter((e) => AGENTS.has(e.actor)));
      } catch {}
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { ignore = true; clearInterval(timer); };
  }, [open, paused]);

  const feed = events.filter((e) => !clinic || !e.locationId || e.locationId === clinic.locationId).slice(0, 12);
  const liveGrok = events.some((e) => (e.actor === "grok_comp_bot_1" || e.actor === "grok_comp_bot_2") && !isDemo(e));

  return (
    <section className="mt-4 rounded-2xl border border-[#00274c]/15 bg-white" aria-label="Grok's reasoning">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-5 py-3 text-left hover:bg-slate-50">
        <span className="flex items-center gap-2 font-semibold">
          <span aria-hidden="true">🔍</span> {open ? "Hide" : "Show"} Grok&apos;s reasoning
          <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
            <span className={`h-1.5 w-1.5 rounded-full bg-emerald-500 ${paused ? "" : "animate-pulse motion-reduce:animate-none"}`} aria-hidden="true" />
            {paused ? "PAUSED" : "LIVE"}
          </span>
        </span>
        <span className="text-xs text-[#00274c]/60">Every step of the latest re-plan, and what the agents sent, so you can check it</span>
      </button>

      {open ? (
        <div className="border-t border-[#00274c]/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1 rounded-full border border-[#00274c]/15 p-1" role="tablist" aria-label="Clinic">
              {clinics.map((c) => (
                <button key={c.locationId} type="button" role="tab" aria-selected={clinic?.locationId === c.locationId} onClick={() => setClinicId(c.locationId)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${clinic?.locationId === c.locationId ? "bg-[#00274c] text-[#ffcb05]" : "hover:bg-slate-100"}`}>
                  {c.name} · {c.order.length}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 text-xs text-[#00274c]/65">
              {shown ? <span>Re-planned {formatClock(shown.generatedAt)} ET</span> : null}
              <button type="button" onClick={() => { setFrozen(plan); setPaused((v) => !v); }}
                className="cursor-pointer rounded-full border border-[#00274c]/25 px-3 py-1 font-semibold text-[#00274c] hover:bg-slate-50">
                {paused ? "▶ Resume live" : "⏸ Pause to check"}
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#00274c]/60">Thinking · {clinic?.name ?? "—"}</h3>
              {!steps.length ? <p className="mt-2 text-sm text-[#00274c]/65">Waiting for the next re-plan…</p> : null}
              <ol className="mt-2 max-h-[30rem] space-y-1.5 overflow-y-auto rounded-xl bg-slate-50 p-3 font-mono text-[12.5px] leading-snug" aria-live="polite">
                {steps.slice(0, revealed).map((step, index) => (
                  <li key={`${index}-${step.text}`} className="grid grid-cols-[4.2rem_minmax(0,1fr)_3.6rem] items-start gap-2">
                    <span className={`rounded px-1.5 py-0.5 text-center text-[10px] font-bold ${KIND[step.kind].tone}`}>{KIND[step.kind].label}</span>
                    <span className="font-sans text-[13px] text-[#00274c]">
                      {step.text}
                      {step.data ? (
                        <details className="mt-0.5">
                          <summary className="cursor-pointer font-sans text-[11px] text-[#00274c]/55 hover:text-[#00274c]">Show data</summary>
                          <pre className="mt-1 max-h-48 overflow-auto rounded bg-white p-2 text-[11px] text-[#00274c]/80">{JSON.stringify(step.data, null, 2)}</pre>
                        </details>
                      ) : null}
                    </span>
                    <span className="text-right text-[11px] text-[#00274c]/45">{step.ms < 1 ? "<1" : Math.round(step.ms)} ms</span>
                  </li>
                ))}
                {revealed < steps.length ? <li className="animate-pulse text-[#00274c]/50 motion-reduce:animate-none">thinking…</li> : null}
              </ol>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#00274c]/60">Agent messages</h3>
              {!liveGrok && events.length ? (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  No live Grok messages yet: Grok&apos;s webhooks aren&apos;t connected, so these come from the built-in fallback rules (same steps) or from demo drills.
                </p>
              ) : null}
              <ol className="mt-2 max-h-[30rem] space-y-2 overflow-y-auto">
                {feed.length === 0 ? <li className="text-sm text-[#00274c]/65">No agent messages for this clinic yet.</li> : null}
                {feed.map((event) => {
                  const { icon, text } = describeEvent(event);
                  const who = isDemo(event) ? { text: "Demo data", tone: "bg-slate-100 text-slate-700" } : actorLabel(event.actor);
                  return (
                    <li key={event.id} className="rounded-xl border border-[#00274c]/10 p-2.5 text-sm">
                      <p className="flex items-center justify-between gap-2 text-[11px] text-[#00274c]/60">
                        <span className={`rounded-full px-1.5 py-0.5 font-semibold ${who.tone}`}>{who.text}</span>
                        <span>{formatClock(event.occurredAt)} ET</span>
                      </p>
                      <p className="mt-1">
                        <span aria-hidden="true" className="mr-1">{icon}</span>
                        {event.patientId ? <Link href={`/staff/patients/${event.patientId}`} className="hover:underline">{text}</Link> : text}
                      </p>
                      {event.payload && typeof event.payload === "object" && typeof (event.payload as Record<string, unknown>).reasoning === "string" ? (
                        <p className="mt-1.5 rounded-lg border-l-2 border-[#ffcb05] bg-[#ffcb05]/10 px-2 py-1 text-xs leading-relaxed">
                          <span className="font-semibold">Reasoning: </span>{String((event.payload as Record<string, unknown>).reasoning)}
                        </p>
                      ) : null}
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[11px] text-[#00274c]/55 hover:text-[#00274c]">What was sent · <code>{event.type}</code></summary>
                        <pre className="mt-1 max-h-48 overflow-auto rounded bg-slate-50 p-2 text-[11px] text-[#00274c]/80">{JSON.stringify(event.payload ?? {}, null, 2)}</pre>
                      </details>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
          <p className="mt-4 text-xs text-[#00274c]/60">
            Disagree with a step? Change the patient&apos;s ESI on the board, reject the proposal in <Link href="/staff/approvals" className="underline">Approvals</Link>, or call someone else from their visit page. Every decision is kept in the <Link href="/staff/audit" className="underline">Audit log</Link>.
          </p>
        </div>
      ) : null}
    </section>
  );
}
