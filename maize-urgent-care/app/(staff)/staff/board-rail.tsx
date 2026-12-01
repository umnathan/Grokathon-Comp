"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { MAIZE_LOCATIONS, type LocationId } from "@/lib/locations";
import type { BoardPatient } from "@/lib/staff/boardOrder";

import { formatClock } from "./format";
import { actorLabel, describeEvent, EsiBadge, type FeedEvent } from "./ui";
import type { ClinicFlow, FlowPlan } from "@/lib/flow";

type Room = { id: string; locationId: string; name: string; status: string; activePatientId: string | null };
type Counts = { redFlags: number; approvals: number; messages: number };

const ROOM_TONE: Record<string, string> = {
  available: "bg-emerald-500 text-white",
  occupied: "bg-[#00274c] text-white",
  cleaning: "bg-amber-400 text-[#00274c]",
  down: "bg-red-600 text-white",
};

function usePoll<T>(url: string, intervalMs: number, reloadToken: number) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as T;
        if (!ignore) { setData(body); setFailed(false); }
      } catch {
        if (!ignore) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), intervalMs);
    return () => { ignore = true; clearInterval(timer); };
  }, [url, intervalMs, reloadToken]);
  return { data, failed };
}

const card = "rounded-2xl border border-[#00274c]/15 bg-white p-4";

export function BoardRail({
  patients,
  locationId,
  reloadToken,
  pending,
  callError,
  onCallNext,
  onShowRedFlags,
  onViewVisit,
  flow,
  flowUnavailable,
  refreshingCallPlan,
  onOpenFlow,
}: {
  patients: BoardPatient[];
  locationId: LocationId | null;
  reloadToken: number;
  pending: string | null;
  callError: { locationId: string; message: string } | null;
  onCallNext: (locationId: LocationId, next: NonNullable<ClinicFlow["next"]>) => void;
  onShowRedFlags: () => void;
  onViewVisit: () => void;
  flow: FlowPlan | null;
  flowUnavailable: boolean;
  refreshingCallPlan: boolean;
  onOpenFlow: () => void;
}) {
  const rooms = usePoll<{ rooms: Room[] }>("/api/rooms", 4000, reloadToken).data?.rooms ?? [];
  const counts = usePoll<Counts>(`/api/staff/counts${locationId ? `?location=${locationId}` : ""}`, 4000, reloadToken).data;
  const feed = usePoll<{ events: (FeedEvent & { patientId?: string | null })[] }>("/api/staff/events", 5000, reloadToken);
  const clinics = MAIZE_LOCATIONS.filter((clinic) => !locationId || clinic.id === locationId);
  const unanswered = patients.filter((patient) => patient.awaitingReply);
  const events = (feed.data?.events ?? []).filter((event) => !locationId || event.locationId === locationId).slice(0, 8);

  return (
    <aside className="contents xl:sticky xl:top-28 xl:col-start-2 xl:row-start-1 xl:block xl:max-h-[calc(100vh-8rem)] xl:self-start xl:space-y-4 xl:overflow-y-auto xl:pr-1" aria-label="Clinic status">
      <section className="rounded-2xl border-2 border-[#ffcb05] bg-white p-4" aria-labelledby="flow-title">
        <div className="flex items-center justify-between gap-2">
          <h2 id="flow-title" className="text-sm font-semibold text-[#00274c]">Next to call</h2>
          <button type="button" onClick={onOpenFlow} className="cursor-pointer text-xs font-semibold underline underline-offset-4">Full plan</button>
        </div>
        {flowUnavailable ? <p className="mt-2 text-sm" role="status">The call plan couldn’t refresh. Waiting for a current plan.</p>
          : !flow ? <p className="mt-2 text-sm text-[#00274c]/70">Loading the call plan…</p> : null}
        <ul className="mt-3 space-y-3">
          {(flow?.clinics ?? []).filter((clinic) => !locationId || clinic.locationId === locationId).map((clinic) => {
            const next = clinic.next;
            const key = `call-next:${clinic.locationId}`;
            return (
              <li key={clinic.locationId} className="rounded-xl bg-slate-50 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold">{clinic.name}</p>
                  <p className="text-xs text-[#00274c]/70">{clinic.waitingCount} waiting</p>
                </div>
                {next ? (
                  <>
                    <p className="mt-1 text-sm">
                      <span className="font-semibold">{next.name}</span> <EsiBadge level={next.esi} />
                      <span className="block text-xs text-[#00274c]/70">{next.roomName} · {next.doctorName}</span>
                    </p>
                    {next.holdReason ? <p className="mt-2 text-xs font-semibold text-amber-900">{next.holdReason}{next.etaMin > 0 && !next.blockedByFlag ? ` · about ${next.etaMin} min` : ""}.</p> : null}
                    {next.callableNow ? (
                      <button type="button" disabled={pending !== null || refreshingCallPlan || flowUnavailable} onClick={() => onCallNext(clinic.locationId, next)}
                        className="mt-2 w-full rounded-full bg-[#00274c] px-3 py-2 text-sm font-semibold text-[#ffcb05] disabled:cursor-not-allowed disabled:opacity-50">
                        {pending === key ? "Calling…" : refreshingCallPlan ? "Refreshing plan…" : `Call ${next.name.split(" ")[0]} to ${next.roomName}`}
                      </button>
                    ) : null}
                    {clinic.predicted.weightedSavedPct && clinic.predicted.weightedSavedPct > 0 ? (
                      <p className="mt-2 text-xs font-semibold text-emerald-800">Projected {clinic.predicted.weightedSavedPct}% less weighted wait vs. first-come</p>
                    ) : clinic.search.plansEvaluated > 1 ? (
                      <p className="mt-1 text-[11px] text-[#00274c]/60">Checked {clinic.search.plansEvaluated.toLocaleString()} plans · first-come is already best</p>
                    ) : null}
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer font-semibold text-[#00274c]/75">Why this call?</summary>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-[#00274c]/80">
                        {next.reasons.map((reason) => <li key={reason}>{reason}</li>)}
                        {next.runnerUp ? <li>Runner-up {next.runnerUp.name}: {next.runnerUp.why}.</li> : null}
                      </ul>
                    </details>
                  </>
                ) : <p className="mt-1 text-xs text-[#00274c]/70">{clinic.summary}</p>}
                {clinic.waitingForMatchingDoctor > 0 || next?.holdReason?.includes("matching doctor") ? (
                  <Link href="/staff/doctors" className="mt-2 inline-block text-xs font-semibold underline underline-offset-4">View doctor roster</Link>
                ) : null}
                {callError?.locationId === clinic.locationId ? <p className="mt-2 text-xs text-red-800" role="alert">{callError.message} {refreshingCallPlan ? "Refreshing the plan." : flowUnavailable ? "" : "Review the refreshed plan before calling."}</p> : null}
              </li>
            );
          })}
        </ul>
        {(flow?.suggestions ?? []).filter((s) => !locationId || s.from === locationId || s.to === locationId).map((suggestion) => (
          <p key={suggestion.from} className="mt-3 rounded-xl bg-sky-50 p-2.5 text-xs text-sky-950">⇄ {suggestion.text}</p>
        ))}
      </section>

      <section className={`${card} order-last xl:order-none`} aria-labelledby="attention-title">
        <h2 id="attention-title" className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">Needs staff</h2>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <a href="#board-red-flags" onClick={onShowRedFlags} className={`rounded-xl px-2 py-3 ${counts?.redFlags ? "bg-red-50 text-red-800" : "bg-slate-50"}`}>
            <p className="text-2xl font-bold tabular-nums">{counts?.redFlags ?? "—"}</p>
            <p className="text-[11px] font-medium leading-tight">Open red flags</p>
          </a>
          <Link href="/staff/approvals" className={`rounded-xl px-2 py-3 ${counts?.approvals ? "bg-[#ffcb05]/30" : "bg-slate-50"}`}>
            <p className="text-2xl font-bold tabular-nums">{counts?.approvals ?? "—"}</p>
            <p className="text-[11px] font-medium leading-tight">Grok proposals</p>
          </Link>
          <a href="#board-unanswered" className={`rounded-xl px-2 py-3 ${unanswered.length ? "bg-sky-50 text-sky-900" : "bg-slate-50"}`}>
            <p className="text-2xl font-bold tabular-nums">{counts ? unanswered.length : "—"}</p>
            <p className="text-[11px] font-medium leading-tight">Messages to answer</p>
          </a>
        </div>
        <div id="board-unanswered" tabIndex={-1} className="mt-3 scroll-mt-28 border-t border-[#00274c]/10 pt-2">
          <h3 className="text-xs font-semibold">Visits awaiting a staff reply</h3>
          {unanswered.length ? (
            <ul className="mt-1 divide-y divide-[#00274c]/10">
              {unanswered.map((patient) => (
                <li key={patient.id}>
                  <Link href={`/staff/patients/${patient.id}#staff-messages`} onClick={onViewVisit} className="block py-2 text-sm font-medium underline underline-offset-4">
                    {patient.name}<span className="block text-xs font-normal">{patient.locationName} · {patient.checkInCode}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-xs text-[#00274c]/70">{counts ? "No messages awaiting a reply." : "Checking for messages…"}</p>}
        </div>
      </section>

      <section className={`${card} order-last xl:order-none`} aria-labelledby="rooms-title">
        <div className="flex items-center justify-between">
          <h2 id="rooms-title" className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">Rooms</h2>
          <Link href="/staff/rooms" className="text-xs font-semibold underline underline-offset-4">Floor map</Link>
        </div>
        <div className="mt-3 space-y-3">
          {clinics.map((clinic) => {
            const clinicRooms = rooms.filter((room) => room.locationId === clinic.id).sort((a, b) => a.name.localeCompare(b.name));
            return (
              <div key={clinic.id}>
                <p className="text-xs font-semibold text-[#00274c]/70">{clinic.name.en}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {clinicRooms.length === 0 ? <span className="text-xs text-[#00274c]/60">No rooms</span> : null}
                  {clinicRooms.map((room) => (
                    <span key={room.id} title={`${room.name} · ${room.status}`} className={`rounded-md px-2 py-1 text-[11px] font-semibold ${ROOM_TONE[room.status] ?? "bg-slate-200"}`}>
                      {room.name}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
          <p className="flex flex-wrap gap-3 text-[11px] text-[#00274c]/70">
            {Object.entries(ROOM_TONE).map(([status, tone]) => (
              <span key={status} className="flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-sm ${tone}`} />{status}</span>
            ))}
          </p>
        </div>
      </section>

      <section className="order-last rounded-2xl bg-[#00274c] p-4 text-white xl:order-none" aria-labelledby="feed-title">
        <div className="flex items-center justify-between">
          <h2 id="feed-title" className="text-sm font-semibold uppercase tracking-wide text-[#ffcb05]">Live activity</h2>
          <Link href="/staff/audit" className="text-xs underline underline-offset-4">Full log</Link>
        </div>
        {feed.failed ? <p className="mt-2 text-xs text-white/80" role="status">Activity refresh unavailable.</p> : null}
        {feed.data && events.length === 0 ? <p className="mt-2 text-sm text-white/80">No activity yet.</p> : null}
        <ol className="mt-2 divide-y divide-white/10">
          {events.map((event) => {
            const { icon, text } = describeEvent(event);
            const actor = actorLabel(event.actor);
            const body = <span className="text-sm leading-snug">{text}</span>;
            return (
              <li key={event.id} className="flex gap-2.5 py-2">
                <span aria-hidden="true" className="mt-0.5 w-5 shrink-0 text-center">{icon}</span>
                <div className="min-w-0 flex-1">
                  {event.patientId ? <Link href={`/staff/patients/${event.patientId}`} className="hover:underline">{body}</Link> : body}
                  <p className="mt-1 flex items-center gap-2 text-[11px] text-white/70">
                    <span className={`rounded-full px-1.5 py-0.5 font-semibold ${actor.tone}`}>{actor.text}</span>
                    {formatClock(event.occurredAt)} ET
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </aside>
  );
}
