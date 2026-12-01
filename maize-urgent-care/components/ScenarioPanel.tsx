"use client";

import Link from "next/link";
import { useState } from "react";

type Drill = { key: string; icon: string; label: string; detail: string; path: string };

const DRILLS: Drill[] = [
  { key: "rush", icon: "🚦", label: "Rush hour (flow optimizer)", detail: "Five more patients arrive at Maize East (3 rooms, an injury doctor and a pediatric doctor), some already past their estimate. Watch the Flow plan reorder the line and explain why.", path: "/api/staff/scenarios/rush" },
  { key: "late", icon: "⏰", label: "Dr. Lee 30 min late", detail: "Alex Rivera is assigned to Dr. Lee. Grok proposes moving Alex to another doctor.", path: "/api/staff/scenarios/provider-late" },
  { key: "room", icon: "⛔", label: "Room 3 down", detail: "Jordan Blake is in Room 3. Grok proposes moving them to a free room.", path: "/api/staff/scenarios/room-down" },
  { key: "noshow", icon: "🚷", label: "Patient no-show", detail: "Sam Okonkwo was called to Room 2 and never arrived. Grok releases the room.", path: "/api/staff/scenarios/no-show" },
  { key: "noresponse", icon: "🔕", label: "Called patient not responding", detail: "A called patient isn’t answering. Grok drafts a check-in and suggests next steps.", path: "/api/staff/scenarios/no-response" },
  { key: "longwait", icon: "⌛", label: "Long wait", detail: "Someone has waited past their estimate. Grok sends an honest update and offers options.", path: "/api/staff/scenarios/long-wait" },
  { key: "drift", icon: "📈", label: "Estimate drift", detail: "The queue moved and an estimate is stale. Grok recalculates and updates the patient.", path: "/api/staff/scenarios/estimate-drift" },
];

type Result = {
  drill: Drill;
  ok: boolean;
  at: string;
  issue?: string;
  why?: string;
  action?: string;
  benefit?: string;
  message?: string;
};

function text(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

export function ScenarioPanel() {
  const [pending, setPending] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);

  async function run(drill: Drill) {
    setPending(drill.key);
    try {
      const response = await fetch(drill.path, { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const action = text(body.recommended_action);
      setResults((current) => [{
        drill,
        ok: response.ok,
        at: new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "America/Detroit" }),
        issue: text(body.issue),
        why: text(body.why_it_matters),
        action,
        benefit: text(body.expected_benefit),
        message: response.ok ? undefined : text(body.message) ?? "That drill did not run.",
      }, ...current].slice(0, 6));
    } catch {
      setResults((current) => [{ drill, ok: false, at: "", message: "That drill did not run. Check the connection." }, ...current]);
    } finally {
      setPending(null);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold text-[#00274c]">Scenario drills</h1>
      <p className="mt-1 max-w-3xl text-sm text-[#00274c]/75">
        Each drill writes the same event a real disruption would. Grok (or the local fallback) reads the clinic, explains the problem, and either fixes it or asks staff to approve the fix.
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ul className="grid gap-3 sm:grid-cols-2">
          {DRILLS.map((drill) => (
            <li key={drill.key} className="flex flex-col rounded-2xl border border-[#00274c]/15 bg-white p-4">
              <p className="flex items-center gap-2 font-semibold"><span aria-hidden="true" className="text-lg">{drill.icon}</span>{drill.label}</p>
              <p className="mt-1 flex-1 text-sm text-[#00274c]/70">{drill.detail}</p>
              <button type="button" disabled={pending !== null} onClick={() => void run(drill)}
                className="mt-3 cursor-pointer rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60">
                {pending === drill.key ? "Running…" : "Run drill"}
              </button>
            </li>
          ))}
        </ul>

        <section aria-live="polite" aria-label="Drill results">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">What Grok did</h2>
          {results.length === 0 ? (
            <div className="mt-3 rounded-2xl border border-dashed border-[#00274c]/25 bg-white p-8 text-center text-sm text-[#00274c]/70">
              Run a drill. Grok’s read of the problem and its proposed fix appear here.
            </div>
          ) : null}
          <ol className="mt-3 space-y-3">
            {results.map((result, index) => (
              <li key={`${result.drill.key}-${index}-${result.at}`} className={`rounded-2xl border bg-white p-4 ${index === 0 ? "border-[#ffcb05] shadow-[inset_4px_0_0_#ffcb05]" : "border-[#00274c]/15 opacity-80"}`}>
                <p className="flex items-center justify-between gap-2 text-xs font-semibold text-[#00274c]/60">
                  <span>{result.drill.icon} {result.drill.label}</span><span>{result.at}</span>
                </p>
                {result.ok ? (
                  <>
                    <p className="mt-1 font-semibold">{result.issue ?? "Done."}</p>
                    <dl className="mt-2 grid gap-1.5 text-sm">
                      {result.why ? <div><dt className="inline font-semibold">Why it matters: </dt><dd className="inline">{result.why}</dd></div> : null}
                      {result.action ? <div><dt className="inline font-semibold">Grok recommends: </dt><dd className="inline">{result.action}</dd></div> : null}
                      {result.benefit ? <div className="text-emerald-900"><dt className="inline font-semibold">Benefit: </dt><dd className="inline">{result.benefit}</dd></div> : null}
                    </dl>
                    <p className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
                      <Link href="/staff/approvals" className="underline underline-offset-4">Review in Approvals</Link>
                      <Link href="/staff/pulse" className="underline underline-offset-4">Clinic Pulse</Link>
                      <Link href="/staff/board" className="underline underline-offset-4">Board</Link>
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-red-800" role="alert">{result.message}</p>
                )}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
