"use client";

import { useEffect, useState } from "react";

type Status = {
  tokenSet: boolean;
  baseUrlSet: boolean;
  triage: { webhookSet: boolean; lastAnswerAt: string | null; waitingNow: number };
  discharge: { webhookSet: boolean; lastAnswerAt: string | null };
  timeouts24h: number;
  timeoutSeconds: number;
};

function ago(iso: string | null) {
  if (!iso) return "no answer yet";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return min < 1 ? "answered just now" : min < 60 ? `last answered ${min} min ago` : `last answered ${Math.round(min / 60)} h ago`;
}

/** Header badge: is Grok actually linked and answering, or are the backup rules doing the work? */
export function GrokStatusBadge() {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch("/api/staff/grok-status", { cache: "no-store" });
        if (response.ok && !ignore) setStatus((await response.json()) as Status);
      } catch {}
    }
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => { ignore = true; clearInterval(timer); };
  }, []);
  if (!status) return null;

  const linked = status.tokenSet && status.triage.webhookSet && status.discharge.webhookSet;
  const answering = Boolean(status.triage.lastAnswerAt || status.discharge.lastAnswerAt);
  const tone = linked && answering ? "bg-emerald-50 text-emerald-900 border-emerald-200"
    : linked ? "bg-sky-50 text-sky-900 border-sky-200" : "bg-amber-50 text-amber-900 border-amber-200";
  const label = linked && answering ? "Grok connected" : linked ? "Grok linked · waiting for first answer" : "Grok not connected · backup rules";
  const rows: [string, boolean, string][] = [
    ["Callback token (GROKBOT_API_TOKEN)", status.tokenSet, status.tokenSet ? "set" : "missing: Grok's answers will be rejected"],
    ["App address (APP_BASE_URL)", status.baseUrlSet, status.baseUrlSet ? "set" : "missing: Grok gets localhost callback links"],
    ["Workflow 1 · triage webhook", status.triage.webhookSet, status.triage.webhookSet ? ago(status.triage.lastAnswerAt) : "not set: backup rules triage"],
    ["Workflow 2 · discharge webhook", status.discharge.webhookSet, status.discharge.webhookSet ? ago(status.discharge.lastAnswerAt) : "not set: backup rules draft summaries"],
  ];

  return (
    <details className="relative">
      <summary className={`flex cursor-pointer list-none items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${tone}`}>
        <span className={`h-2 w-2 rounded-full ${linked && answering ? "bg-emerald-500" : linked ? "bg-sky-500" : "bg-amber-500"}`} aria-hidden="true" />
        {label}
      </summary>
      <div className="absolute right-0 z-30 mt-2 w-[22rem] rounded-2xl border border-[#00274c]/15 bg-white p-4 text-sm shadow-xl">
        <p className="font-semibold">Grok connection</p>
        <ul className="mt-2 space-y-2">
          {rows.map(([name, ok, note]) => (
            <li key={name} className="flex gap-2">
              <span aria-hidden="true">{ok ? "✅" : "⚠️"}</span>
              <span><span className="font-medium">{name}</span><span className="block text-xs text-[#00274c]/65">{note}</span></span>
            </li>
          ))}
        </ul>
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-[#00274c]/75">
          Safety net: if Grok doesn&apos;t answer within {status.timeoutSeconds} s, the backup rules take over so no patient is stuck.
          {status.triage.waitingNow ? ` ${status.triage.waitingNow} waiting on triage now.` : ""}
          {status.timeouts24h ? ` ${status.timeouts24h} timeout${status.timeouts24h === 1 ? "" : "s"} in the last 24 h (see Audit).` : ""}
        </p>
      </div>
    </details>
  );
}
