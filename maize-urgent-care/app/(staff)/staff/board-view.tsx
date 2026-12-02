"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { ESI_LABELS } from "@/lib/copy";
import { CARE_FOCUS, isCareFocus } from "@/lib/careFocus";
import { findMaizeLocation } from "@/lib/locations";
import { useStaffLocation } from "./staff-location";
import { useStaffName } from "./staff-identity";
import { BoardRail } from "./board-rail";
import { FlowView } from "./flow-view";
import { GrokStatusBadge } from "./grok-status";
import type { ClinicFlow, FlowPlan } from "@/lib/flow";
import { BodyDot, EsiBadge, PainPill, WaitBar, esiBorder, painScore, symptomSummary } from "./ui";
import type { BoardPatient, BoardResponse, QueueGroup } from "@/lib/staff/boardOrder";

import { sendJson } from "./api-client";
import { formatClock, formatWhen, GROUP_LABEL, statusLabel } from "./format";
import type { LocationId } from "@/lib/locations";

const fieldClass =
  "rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]";
const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const ackButton =
  "cursor-pointer rounded-full bg-red-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

const ESI_OPTIONS = [1, 2, 3, 4, 5] as const;
const BOARD_RETURN_KEY = "maize-staff-board-return";
const isWaiting = (patient: BoardPatient) => patient.status === "waiting" || patient.status === "escalated";

export function StaffBoard() {
  const { location, selection, setSelection } = useStaffLocation();
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { name: staffName } = useStaffName();
  const [callError, setCallError] = useState<{ locationId: string; message: string } | null>(null);
  const [draftEsi, setDraftEsi] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [leftReasons, setLeftReasons] = useState<Record<string, string>>({});
  const [reloadToken, setReloadToken] = useState(0);
  const [flow, setFlow] = useState<FlowPlan | null>(null);
  const [flowUnavailable, setFlowUnavailable] = useState(false);
  const [refreshingCallPlan, setRefreshingCallPlan] = useState(false);
  const [mode, setModeState] = useState<"board" | "flow">("board");
  const seenIds = useRef<Set<string> | null>(null);
  const [arrivals, setArrivals] = useState<BoardPatient[]>([]);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());

  // A patient who submits the check-in form pops up here, and the flow plan re-optimizes right away.
  useEffect(() => {
    if (!board) return;
    const ids = board.patients.map((p) => p.id);
    if (seenIds.current === null) {
      seenIds.current = new Set(ids);
      return;
    }
    const fresh = board.patients.filter((p) => !seenIds.current!.has(p.id));
    if (!fresh.length) {
      // Keep toasts current as triage fills in ESI.
      setArrivals((current) => current.map((a) => board.patients.find((p) => p.id === a.id) ?? a));
      return;
    }
    for (const p of fresh) seenIds.current.add(p.id);
    setArrivals((current) => [...fresh, ...current].slice(0, 4));
    setNewIds((current) => new Set([...current, ...fresh.map((p) => p.id)]));
    setReloadToken((value) => value + 1);
  }, [board]);

  useEffect(() => {
    if (!arrivals.length) return;
    const timer = setTimeout(() => setArrivals((current) => current.slice(0, -1)), 30000);
    return () => clearTimeout(timer);
  }, [arrivals]);

  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("view") === "flow") setModeState("flow");
    } catch {}
  }, []);

  function setMode(next: "board" | "flow") {
    setModeState(next);
    try {
      const url = new URL(window.location.href);
      if (next === "flow") url.searchParams.set("view", "flow");
      else url.searchParams.delete("view");
      window.history.replaceState(null, "", url.toString());
      window.scrollTo({ top: 0 });
    } catch {}
  }
  const [refreshRequested, setRefreshRequested] = useState(false);
  const [search, setSearch] = useState("");
  const [longestWaitFirst, setLongestWaitFirst] = useState(false);
  const returnScroll = useRef<number | null>(null);
  const boardReady = board !== null;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(BOARD_RETURN_KEY);
      if (!raw) return;
      sessionStorage.removeItem(BOARD_RETURN_KEY);
      const saved = JSON.parse(raw) as { search?: string; selection?: string; scroll?: number; longestWaitFirst?: boolean };
      setSearch(typeof saved.search === "string" ? saved.search : "");
      setLongestWaitFirst(saved.longestWaitFirst === true);
      setSelection(findMaizeLocation(saved.selection)?.id ?? "all");
      if (typeof saved.scroll === "number") returnScroll.current = saved.scroll;
    } catch {}
  }, [setSelection]);

  useEffect(() => {
    if (!boardReady || returnScroll.current === null) return;
    const frame = requestAnimationFrame(() => {
      window.scrollTo({ top: returnScroll.current ?? 0, behavior: "instant" });
      returnScroll.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [boardReady]);

  function saveBoardPosition() {
    try {
      sessionStorage.setItem(BOARD_RETURN_KEY, JSON.stringify({ selection, search, longestWaitFirst, scroll: window.scrollY }));
    } catch {}
  }

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;

    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch("/api/staff/board", {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as BoardResponse & { message?: string };
        if (!response.ok) {
          throw new Error(payload.message ?? "Could not load the board.");
        }
        if (!controller.signal.aborted) {
          setBoard(payload);
          setLoadError(null);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : "Could not load the board.");
        }
      } finally {
        loading = false;
        if (!controller.signal.aborted) setRefreshRequested(false);
      }
    }

    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [reloadToken]);

  async function acknowledge(patient: BoardPatient, flag: string) {
    const key = `ack:${patient.id}:${flag}`;
    if (!staffName.trim()) {
      setActionError({ key, message: "Enter your name before acknowledging." });
      return;
    }
    setPending(key);
    setActionError(null);
    try {
      await sendJson(`/api/staff/patients/${patient.id}/acknowledge-red-flag`, "POST", {
        flag,
        acknowledgedBy: staffName.trim(),
      });
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "Could not acknowledge that flag.",
      });
    } finally {
      setPending(null);
    }
  }

  async function saveEsi(patient: BoardPatient) {
    const key = `esi:${patient.id}`;
    const selected = draftEsi[patient.id] ?? (patient.esiLevel == null ? "" : String(patient.esiLevel));
    const esiLevel = Number(selected);
    if (!ESI_OPTIONS.some((level) => level === esiLevel)) {
      setActionError({ key, message: "Choose an ESI level from 1 to 5." });
      return;
    }
    setPending(key);
    setActionError(null);
    try {
      await sendJson(`/api/staff/patients/${patient.id}/override-esi`, "POST", { esiLevel });
      setDraftEsi((current) => {
        const next = { ...current };
        delete next[patient.id];
        return next;
      });
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "Could not save ESI.",
      });
      reload();
    } finally {
      setPending(null);
    }
  }

  async function runAction(key: string, url: string, body: unknown) {
    setPending(key);
    setActionError(null);
    try {
      await sendJson(url, "POST", body);
      reload();
    } catch (error) {
      setActionError({
        key,
        message: error instanceof Error ? error.message : "That action did not apply.",
      });
    } finally {
      setPending(null);
    }
  }

  const scopedBoard = board && location
    ? { ...board, patients: board.patients.filter((patient) => patient.locationId === location.id) }
    : board;
  const patients = scopedBoard?.patients ?? [];
  const query = search.trim().toLowerCase();
  const codeQuery = query.replace(/[\s-]/g, "");
  const filtersActive = Boolean(query);
  const visiblePatients = patients.filter((patient) => {
    const matchesSearch = !query || patient.name.toLowerCase().includes(query) ||
      Boolean(codeQuery && patient.checkInCode.toLowerCase().replace(/[\s-]/g, "").includes(codeQuery));
    return matchesSearch;
  });
  const groups = groupPatients(visiblePatients);
  const boardTime = Date.parse(board?.generatedAt ?? "");
  if (longestWaitFirst) {
    for (const group of groups) {
      group.patients.sort((a, b) => Number(isWaiting(b)) - Number(isWaiting(a)) ||
        (isWaiting(a) && isWaiting(b) ? Date.parse(a.arrivedAt) - Date.parse(b.arrivedAt) : 0));
    }
  }
  const hiddenFlagCount = patients.filter((patient) => patient.queueGroup === "unacknowledged_red_flag").length -
    visiblePatients.filter((patient) => patient.queueGroup === "unacknowledged_red_flag").length;

  function clearFilters() {
    setSearch("");
  }

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch("/api/staff/flow", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Could not load the call plan.");
        const plan = (await response.json()) as FlowPlan;
        if (!controller.signal.aborted) {
          setFlow(plan);
          setFlowUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) setFlowUnavailable(true);
      } finally {
        loading = false;
        if (!controller.signal.aborted) setRefreshingCallPlan(false);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [reloadToken]);

  async function callNext(locationId: LocationId, next: NonNullable<ClinicFlow["next"]>) {
    const key = `call-next:${locationId}`;
    setPending(key);
    setCallError(null);
    try {
      await sendJson("/api/rooms/call-next", "POST", { locationId, patientId: next.patientId, roomId: next.roomId, providerId: next.doctorId });
    } catch (error) {
      setCallError({ locationId, message: error instanceof Error ? error.message : "Could not call the next patient." });
    } finally {
      setRefreshingCallPlan(true);
      reload();
      setPending(null);
    }
  }

  const etaById = new Map((flowUnavailable ? [] : flow?.clinics ?? []).flatMap((clinic) => clinic.order.map((call, index) => [call.patientId, { eta: call.etaMin, place: index + 1, doctor: call.doctorName, callable: index === 0 && Boolean(clinic.next?.callableNow) }] as const)));
  const waitingNow = patients.filter(isWaiting);
  const estimates = waitingNow.flatMap((p) => (p.waitEstimateMin == null ? [] : [p.waitEstimateMin]));
  const meanWait = estimates.length ? Math.round(estimates.reduce((a, b) => a + b, 0) / estimates.length) : null;
  const overdue = waitingNow.filter((p) => p.waitEstimateMin != null && (boardTime - Date.parse(p.arrivedAt)) / 60000 > p.waitEstimateMin).length;
  const metrics = [
    { label: "Waiting", value: board ? waitingNow.length : "—", note: overdue ? `${overdue} past estimate` : "all within estimate", alert: overdue > 0 },
    { label: "Mean estimated wait", value: meanWait == null ? "—" : `${meanWait} min`, note: "for patients in line", alert: false },
    { label: "Called / in a room", value: board ? patients.filter((p) => p.status === "called" || p.status === "in_progress").length : "—", note: `${patients.filter((p) => p.status === "in_progress").length} with a clinician`, alert: false },
    { label: "Open red flags", value: board ? patients.filter((p) => p.unacknowledgedRedFlags.length > 0).length : "—", note: "pinned to the top", alert: patients.some((p) => p.unacknowledgedRedFlags.length > 0) },
  ];

  const toggle = (
    <div className="flex rounded-full border border-[#00274c]/20 bg-white p-1 shadow-sm" role="tablist" aria-label="Board view">
      {([["board", "▦ Command center"], ["flow", "🧠 Flow optimizer"]] as const).map(([value, label]) => (
        <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)}
          className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-semibold transition ${mode === value ? "bg-[#00274c] text-[#ffcb05]" : "text-[#00274c] hover:bg-slate-100"}`}>
          {label}
        </button>
      ))}
    </div>
  );

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{mode === "flow" ? "Flow optimizer" : "Clinic Command Center"}</h1>
        <p className="mt-1 text-sm text-[#00274c]/75">
          <span className="font-semibold text-[#00274c]">{location?.name.en ?? "All clinics"}</span>
          {mode === "flow" ? " · the best call order right now, and why" : " · Red flags pinned first, then ESI 1→5, then earliest arrival."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex items-center gap-2 text-sm text-[#00274c]/70">
          <span className={`h-2 w-2 rounded-full ${loadError ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden="true" />
          {board ? (
            <>{loadError ? "Last updated " : "Live · "}<time dateTime={board.generatedAt}>{formatClock(board.generatedAt)} ET</time></>
          ) : loadError ? "Board unavailable" : "Loading the board"}
        </p>
        <GrokStatusBadge />
        {mode === "board" ? (
          <button
            type="button"
            className={outlineButton}
            disabled={refreshRequested}
            onClick={() => {
              setRefreshRequested(true);
              reload();
            }}
          >
            {refreshRequested ? "Refreshing…" : "Refresh"}
          </button>
        ) : null}
        {toggle}
      </div>
    </div>
  );

  const toasts = arrivals.length ? (
    <div className="fixed right-4 top-28 z-40 w-[22rem] max-w-[calc(100vw-2rem)] space-y-2" aria-live="polite" aria-label="New check-ins">
      {arrivals.map((p) => (
        <div key={p.id} className="rounded-2xl border-2 border-[#ffcb05] bg-white p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-[#00274c]/60">🆕 New check-in · {p.locationName}</p>
            <button type="button" aria-label={`Dismiss ${p.name}`} onClick={() => setArrivals((c) => c.filter((a) => a.id !== p.id))} className="cursor-pointer text-[#00274c]/50 hover:text-[#00274c]">✕</button>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-2 font-semibold">
            {p.name.replace(/\s*\(synthetic\)/i, "")} {p.esiLevel ? <EsiBadge level={p.esiLevel} /> : <span className="text-xs font-normal text-[#00274c]/60">Grok is triaging…</span>} <PainPill score={painScore(p.symptoms)} />
          </p>
          <p className="mt-1 text-sm text-[#00274c]/80">{symptomSummary(p.symptoms, 80)}</p>
          {p.unacknowledgedRedFlags.length ? <p className="mt-1 text-xs font-semibold text-red-700">🚩 {p.unacknowledgedRedFlags.join(", ")}</p> : null}
          <p className="mt-1 text-xs text-[#00274c]/60">Added to the flow plan{etaById.get(p.id) ? ` · #${etaById.get(p.id)!.place} in line, called in ~${etaById.get(p.id)!.eta} min` : ""}.</p>
          <div className="mt-3 flex gap-2">
            <Link href={`/staff/patients/${p.id}#intake`} className="rounded-full bg-[#00274c] px-3 py-1.5 text-xs font-semibold text-[#ffcb05]">View intake form</Link>
            <button type="button" onClick={() => setMode("flow")} className="cursor-pointer rounded-full border border-[#00274c]/25 px-3 py-1.5 text-xs font-semibold">See flow plan</button>
          </div>
        </div>
      ))}
    </div>
  ) : null;

  if (mode === "flow") {
    return (
      <div>
        {toasts}
        {header}
        <div className="mt-2"><FlowView embedded refreshKey={reloadToken} /></div>
      </div>
    );
  }

  return (
    <div>
      {toasts}
      {header}

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className={`rounded-2xl border bg-white px-4 py-3 ${metric.alert ? "border-red-300" : "border-[#00274c]/15"}`}>
            <p className="text-xs font-medium text-[#00274c]/70">{metric.label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${metric.alert ? "text-red-700" : ""}`}>{metric.value}</p>
            <p className="text-xs text-[#00274c]/60">{metric.note}</p>
          </div>
        ))}
      </div>

      {loadError ? (
        <p className="mt-4 rounded-xl border border-[#00274c]/20 bg-white px-4 py-3 text-sm" role="alert">
          {board ? "Couldn’t refresh. Showing the last loaded board. " : ""}{loadError}
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <BoardRail
        patients={patients}
        locationId={location?.id ?? null}
        reloadToken={reloadToken}
        pending={pending}
        callError={callError}
        onCallNext={(id, next) => void callNext(id, next)}
        onOpenFlow={() => setMode("flow")}
        onShowRedFlags={clearFilters}
        onViewVisit={saveBoardPosition}
        flow={flow}
        flowUnavailable={flowUnavailable}
        refreshingCallPlan={refreshingCallPlan}
      />
      <div className="min-w-0 xl:col-start-1 xl:row-start-1">
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-3" aria-label="Find a visit">
        <div className="flex flex-wrap items-center gap-2">
          <label className="min-w-56 flex-1">
            <span className="sr-only">Patient name or check-in code</span>
            <input
              type="search"
              placeholder="Search name or check-in code…"
              className={`${fieldClass} w-full`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
            />
          </label>
          {filtersActive ? <button type="button" className={outlineButton} onClick={clearFilters}>Clear</button> : null}
          <button type="button" aria-pressed={longestWaitFirst} className={longestWaitFirst ? blueButton : outlineButton} onClick={() => setLongestWaitFirst((current) => !current)}>
            Longest waits first
          </button>
        </div>
        <p className="mt-2 px-1 text-xs text-[#00274c]/70" role="status">
          {board ? `Showing ${visiblePatients.length} of ${patients.length} visits.` : ""}
          {hiddenFlagCount > 0 ? ` ${hiddenFlagCount} ${hiddenFlagCount === 1 ? "visit with an unacknowledged red flag is" : "visits with unacknowledged red flags are"} outside this search.` : ""}
          {longestWaitFirst ? " Sorted within each priority group. Next to call follows the flow plan." : ""}
        </p>
      </section>

      {board && patients.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-[#00274c]/15 bg-white p-6 text-sm">
          No one is in the clinic right now.
        </p>
      ) : null}
      {board && patients.length > 0 && visiblePatients.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-[#00274c]/15 bg-white p-5 text-sm">No visits match these filters.</p>
      ) : null}

      <div id="board-red-flags" tabIndex={-1} className="mt-5 scroll-mt-28 space-y-6">
        {groups.map((group) => (
          <section key={group.group}>
            <h2 className={`flex items-center gap-2 text-sm font-semibold uppercase tracking-wide ${group.group === "unacknowledged_red_flag" ? "text-red-700" : "text-[#00274c]/70"}`}>
              {group.group === "unacknowledged_red_flag" ? <span className="h-2 w-2 animate-pulse rounded-full bg-red-600 motion-reduce:animate-none" aria-hidden="true" /> : null}
              {GROUP_LABEL[group.group]} <span className="font-normal normal-case text-[#00274c]/60">· {group.patients.length}</span>
            </h2>
            <div className="mt-2 space-y-2">
              {group.patients.map((patient) => (
                <PatientCard
                  key={patient.id}
                  plannedEta={etaById.get(patient.id) ?? null}
                  isNew={newIds.has(patient.id)}
                  patient={patient}
                  boardTime={boardTime}
                  onViewVisit={saveBoardPosition}
                  pinned={group.group === "unacknowledged_red_flag"}
                  draftEsi={draftEsi[patient.id] ?? (patient.esiLevel == null ? "" : String(patient.esiLevel))}
                  onDraftEsi={(value) =>
                    setDraftEsi((current) => ({ ...current, [patient.id]: value }))
                  }
                  pending={pending}
                  actionError={actionError}
                  onAcknowledge={(flag) => void acknowledge(patient, flag)}
                  onSaveEsi={() => void saveEsi(patient)}
                  leftReason={leftReasons[patient.id] ?? "walked_out"}
                  onLeftReason={(value) =>
                    setLeftReasons((current) => ({ ...current, [patient.id]: value }))
                  }
                  onStart={() =>
                    void runAction(`start:${patient.id}`, `/api/staff/patients/${patient.id}/start`, {})
                  }
                  onComplete={() =>
                    void runAction(
                      `complete:${patient.id}`,
                      `/api/staff/patients/${patient.id}/complete`,
                      {},
                    )
                  }
                  onLeft={() =>
                    void runAction(`left:${patient.id}`, `/api/staff/patients/${patient.id}/left`, {
                      leftReason: leftReasons[patient.id] ?? "walked_out",
                    })
                  }
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      </div>
      </div>
    </div>
  );
}
function groupPatients(patients: BoardPatient[]): { group: QueueGroup; patients: BoardPatient[] }[] {
  const groups: { group: QueueGroup; patients: BoardPatient[] }[] = [];
  for (const patient of patients) {
    const last = groups[groups.length - 1];
    if (!last || last.group !== patient.queueGroup) {
      groups.push({ group: patient.queueGroup, patients: [patient] });
    } else {
      last.patients.push(patient);
    }
  }
  return groups;
}

function PatientCard({
  isNew,
  plannedEta,
  patient,
  boardTime,
  onViewVisit,
  pinned,
  draftEsi,
  onDraftEsi,
  pending,
  actionError,
  onAcknowledge,
  onSaveEsi,
  leftReason,
  onLeftReason,
  onStart,
  onComplete,
  onLeft,
}: {
  isNew: boolean;
  plannedEta: { eta: number; place: number; doctor: string; callable: boolean } | null;
  patient: BoardPatient;
  boardTime: number;
  onViewVisit: () => void;
  pinned: boolean;
  draftEsi: string;
  onDraftEsi: (value: string) => void;
  pending: string | null;
  actionError: { key: string; message: string } | null;
  onAcknowledge: (flag: string) => void;
  onSaveEsi: () => void;
  leftReason: string;
  onLeftReason: (value: string) => void;
  onStart: () => void;
  onComplete: () => void;
  onLeft: () => void;
}) {
  const esiKey = `esi:${patient.id}`;
  const cardPending = pending !== null;

  const waiting = isWaiting(patient);
  const pain = painScore(patient.symptoms);
  const ackedFlags = patient.redFlagAcks.filter((ack) => ack.acknowledgedAt);
  const actions = (
    <>
      {!pinned && patient.status === "called" ? (
        <button type="button" className={blueButton} disabled={cardPending} onClick={onStart}>
          {pending === `start:${patient.id}` ? "Starting…" : "Start visit"}
        </button>
      ) : null}
      {!pinned && patient.status === "in_progress" ? (
        <button type="button" className={blueButton} disabled={cardPending} onClick={onComplete}>
          {pending === `complete:${patient.id}` ? "Completing…" : "Complete visit"}
        </button>
      ) : null}
      <Link href={`/staff/patients/${patient.id}`} onClick={onViewVisit} className="rounded-full border border-[#00274c]/20 px-3 py-1.5 text-sm font-semibold hover:bg-slate-50">Open →</Link>
    </>
  );

  return (
    <article
      className={`rounded-xl border border-l-4 bg-white p-4 transition hover:shadow-sm ${esiBorder(patient.esiLevel)} ${
        pinned ? "border-red-300 ring-2 ring-red-500/20" : "border-[#00274c]/15"
      }`}
    >
      <div className="flex gap-4">
        <BodyDot area={patient.bodyArea} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/staff/patients/${patient.id}`} onClick={onViewVisit} className="break-words text-base font-semibold hover:underline">{patient.name}</Link>
            <EsiBadge level={patient.esiLevel} />
            {isNew ? <span className="animate-pulse rounded-full bg-[#ffcb05] px-2 py-0.5 text-xs font-bold motion-reduce:animate-none">NEW</span> : null}
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold">{statusLabel(patient.status)}</span>
            <PainPill score={pain} />
            {patient.awaitingReply ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900">✉ Message waiting</span> : null}
          </div>
          <p className="mt-1 text-sm leading-snug">{symptomSummary(patient.symptoms)}</p>
          <p className="mt-1 text-xs text-[#00274c]/65">
            {patient.locationName} · {patient.checkInCode}
            {isCareFocus(patient.careFocus) ? ` · ${CARE_FOCUS[patient.careFocus]}` : ""}
            {patient.esiSource === "staff" ? " · ESI set by staff" : patient.esiSource === "fallback" ? " · triaged by fallback" : patient.esiSource === "bot" ? " · triaged by Grok" : ""}
          </p>
          {ackedFlags.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ackedFlags.map((ack) => (
                <span key={ack.flag} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs" title={`Acknowledged by ${ack.acknowledgedBy} at ${formatWhen(ack.acknowledgedAt ?? "")} ET`}>✓ {ack.flag}</span>
              ))}
            </div>
          ) : null}
          <div className="mt-3 sm:hidden">
            {waiting ? <WaitBar arrivedAt={patient.arrivedAt} estimateMin={patient.waitEstimateMin} now={boardTime} /> : null}
            {waiting && plannedEta ? <ProjectedCall plan={plannedEta} /> : null}
            <div className="mt-2 flex flex-wrap items-center gap-2">{actions}</div>
          </div>
        </div>
        <div className="hidden w-56 shrink-0 flex-col items-end gap-2 sm:flex">
          <p className="text-right text-sm">
            <span className="font-semibold">{patient.roomName ?? (waiting ? "In the waiting room" : "No room")}</span>
            {patient.providerName ? <span className="block text-xs text-[#00274c]/70">{patient.providerName}</span> : null}
          </p>
          {waiting ? <WaitBar arrivedAt={patient.arrivedAt} estimateMin={patient.waitEstimateMin} now={boardTime} /> : <p className="text-xs text-[#00274c]/65">Arrived {formatClock(patient.arrivedAt)} ET</p>}
          {waiting && plannedEta ? <ProjectedCall plan={plannedEta} /> : null}
          <div className="flex flex-wrap justify-end gap-2">{actions}</div>
        </div>
      </div>

      {pinned ? (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-900">
          <p className="text-xs font-bold uppercase tracking-wide">🚩 Red flag — needs acknowledgement</p>
          <ul className="mt-2 space-y-2">
            {patient.unacknowledgedRedFlags.map((flag) => {
              const key = `ack:${patient.id}:${flag}`;
              return (
                <li key={flag} className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-semibold">{flag}</span>
                  <button
                    type="button"
                    className={ackButton}
                    disabled={cardPending}
                    onClick={() => onAcknowledge(flag)}
                  >
                    {pending === key ? "Acknowledging…" : "Acknowledge"}
                  </button>
                </li>
              );
            })}
          </ul>
          {actionError?.key.startsWith(`ack:${patient.id}:`) ? (
            <p className="mt-2 text-sm" role="alert">
              {actionError.message}
            </p>
          ) : null}
        </div>
      ) : null}

      <details className="mt-2">
        <summary className="w-fit cursor-pointer py-1 text-xs font-semibold text-[#00274c]/75">Details, ESI override, mark left</summary>
        {patient.queuePosition != null && waiting ? <p className="mt-2 text-sm"><strong>Triage queue position</strong> · #{patient.queuePosition}</p> : null}
        <p className="mt-2 text-sm"><strong>Full intake</strong> · {patient.symptoms}</p>
        <p className="mt-1 text-sm"><strong>Triage</strong> · {patient.triageReason ?? "No triage note yet."}</p>
        {patient.providerName ? <p className="mt-1 text-sm"><strong>Provider</strong> · {patient.providerName}</p> : null}
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSaveEsi();
        }}
      >
        <label className="text-sm font-medium">
          ESI
          <select
            className={`${fieldClass} mt-1 block`}
            value={draftEsi}
            onChange={(event) => onDraftEsi(event.target.value)}
          >
            <option value="">Choose</option>
            {ESI_OPTIONS.map((level) => (
              <option key={level} value={level}>
                {level} · {ESI_LABELS[level]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={blueButton} disabled={cardPending}>
          {pending === esiKey ? "Saving…" : "Save ESI"}
        </button>
        <p className="pb-2 text-sm text-[#00274c]/75">
          Original ESI {patient.esiLevelOriginal ?? "not set"} stays on the record.
        </p>
      </form>
      {actionError?.key === esiKey ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        {["checked_in", "triaging", "waiting", "called", "escalated", "in_progress"].includes(
          patient.status,
        ) ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              onLeft();
            }}
          >
            <label className="text-sm font-medium">
              Mark left
              <select
                className={`${fieldClass} mt-1 block`}
                value={leftReason}
                onChange={(event) => onLeftReason(event.target.value)}
              >
                <option value="walked_out">Walked out</option>
                <option value="no_show">No-show</option>
                <option value="cancelled">Cancelled</option>
                <option value="other">Other</option>
              </select>
            </label>
            <button type="submit" className={outlineButton} disabled={cardPending}>
              {pending === `left:${patient.id}` ? "Saving…" : "Mark left"}
            </button>
          </form>
        ) : null}
      </div>
      {actionError?.key === `left:${patient.id}` ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}
      </details>
      {actionError?.key === `start:${patient.id}` || actionError?.key === `complete:${patient.id}` ? (
        <p className="mt-2 text-sm" role="alert">{actionError.message}</p>
      ) : null}
    </article>
  );
}

function ProjectedCall({ plan }: { plan: { eta: number; place: number; doctor: string; callable: boolean } }) {
  return (
    <p className="text-xs font-semibold text-[#00274c] sm:text-right" title={`Projected call order with ${plan.doctor}`}>
      {plan.callable ? "Next to call" : `Projected call order #${plan.place}`}
      {plan.eta > 0 ? ` · in about ${plan.eta} min` : ""}
    </p>
  );
}
