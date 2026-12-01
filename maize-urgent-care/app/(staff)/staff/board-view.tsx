"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { ESI_LABELS } from "@/lib/copy";
import { MAIZE_LOCATIONS } from "@/lib/locations";
import type { BoardPatient, BoardResponse, QueueGroup } from "@/lib/staff/boardOrder";

import { sendJson } from "./api-client";
import { formatClock, formatWhen, GROUP_LABEL, statusLabel } from "./format";

const fieldClass =
  "rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]";
const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const ackButton =
  "rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

const ESI_OPTIONS = [1, 2, 3, 4, 5] as const;

type ActivityEvent = { id: string; type: string; actor: string; occurredAt: string };

function ClinicOverview({ board, reloadToken }: { board: BoardResponse | null; reloadToken: number }) {
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [activityError, setActivityError] = useState(false);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const response = await fetch("/api/staff/events", { cache: "no-store" });
        if (!response.ok) throw new Error("Activity unavailable");
        const body = (await response.json()) as { events: ActivityEvent[] };
        if (!Array.isArray(body.events)) throw new Error("Activity unavailable");
        if (!ignore) { setEvents(body.events); setActivityError(false); }
      } catch {
        if (!ignore) setActivityError(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => { ignore = true; clearInterval(timer); };
  }, [reloadToken]);

  const waiting = board?.patients.filter((p) => p.status === "waiting" || p.status === "escalated");
  const estimates = waiting?.flatMap((p) => p.waitEstimateMin == null ? [] : [p.waitEstimateMin]) ?? [];
  const average = estimates.length ? Math.round(estimates.reduce((a, b) => a + b, 0) / estimates.length) : null;
  const metrics = [
    { label: "Waiting / escalated", value: waiting?.length ?? "—" },
    { label: "Mean estimated wait", value: average == null ? "—" : average + " min" },
    { label: "In treatment", value: board?.patients.filter((p) => p.status === "in_progress").length ?? "—" },
    { label: "Patients with open flags", value: board?.patients.filter((p) => p.unacknowledgedRedFlags.length > 0).length ?? "—" },
  ];
  return (
    <section className="mt-6 space-y-4" aria-label="Clinic overview">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-2xl border border-[#00274c]/15 bg-white p-4">
            <p className="text-xs font-medium text-[#00274c]/75">{metric.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{metric.value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-2xl bg-[#00274c] p-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-[#ffcb05]">Clinic activity</h2>
          <Link href="/staff/audit" className="text-sm underline underline-offset-4">Full audit log</Link>
        </div>
        <p className="mt-1 text-xs text-white/80">Recorded actions, with their actual source. System actions may include local fallback.</p>
        {activityError ? <p className="mt-3 text-sm" role="status">Activity refresh unavailable. Any entries below may be stale.</p> : null}
        {events === null && !activityError ? <p className="mt-3 text-sm">Loading activity…</p> : null}
        {events?.length === 0 ? <p className="mt-3 text-sm">No activity recorded yet.</p> : null}
        <ul className="mt-3 divide-y divide-white/15">
          {events?.slice(0, 5).map((event) => (
            <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="capitalize">{event.type.replace(/[._]/g, " ")}</span>
              <span className="flex items-center gap-2">
                <span className={event.actor === "grok_comp_bot_1" || event.actor === "grok_comp_bot_2" ? "rounded-full bg-[#ffcb05] px-2 py-1 text-xs font-semibold text-[#00274c]" : "rounded-full bg-white/15 px-2 py-1 text-xs"}>
                  {event.actor === "grok_comp_bot_1" ? "Grok · Triage" : event.actor === "grok_comp_bot_2" ? "Grok · Discharge" : event.actor === "system" ? "System" : event.actor === "staff" ? "Staff" : event.actor.replaceAll("_", " ")}
                </span>
                <span className="text-xs text-white/75">{formatClock(event.occurredAt)} ET</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function StaffBoard() {
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [staffName, setStaffName] = useState("Front desk (synthetic)");
  const [draftEsi, setDraftEsi] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(
    null,
  );
  const [leftReasons, setLeftReasons] = useState<Record<string, string>>({});
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshRequested, setRefreshRequested] = useState(false);
  const [search, setSearch] = useState("");
  const [locationFilter, setLocationFilter] = useState("");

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

  const patients = board?.patients ?? [];
  const query = search.trim().toLowerCase();
  const codeQuery = query.replace(/[\s-]/g, "");
  const filtersActive = Boolean(query || locationFilter);
  const visiblePatients = patients.filter((patient) => {
    const matchesLocation = !locationFilter || patient.locationName === locationFilter;
    const matchesSearch = !query || patient.name.toLowerCase().includes(query) ||
      Boolean(codeQuery && patient.checkInCode.toLowerCase().replace(/[\s-]/g, "").includes(codeQuery));
    return matchesLocation && matchesSearch;
  });
  const groups = groupPatients(visiblePatients);
  const hiddenFlagCount = patients.filter((patient) => patient.queueGroup === "unacknowledged_red_flag").length -
    visiblePatients.filter((patient) => patient.queueGroup === "unacknowledged_red_flag").length;

  function clearFilters() {
    setSearch("");
    setLocationFilter("");
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Clinic Command Center</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#00274c]/80">
            Pinned red flags first, then acknowledged flags, then everyone else.
            Inside each group: ESI 1 through 5, then earliest arrival. This refreshes
            every 3 seconds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-[#00274c]/70">
            {board ? (
              <>{loadError ? "Last updated " : "Updated "}<time dateTime={board.generatedAt}>{formatClock(board.generatedAt)} ET</time></>
            ) : loadError ? "Board unavailable" : "Loading the board"}
          </p>
          <button
            type="button"
            className={outlineButton}
            disabled={refreshRequested}
            onClick={() => {
              setRefreshRequested(true);
              reload();
            }}
          >
            {refreshRequested ? "Refreshing…" : "Refresh board"}
          </button>
        </div>
      </div>

      <ClinicOverview board={board} reloadToken={reloadToken} />

      <label className="mt-6 block max-w-sm text-sm font-medium">
        Your name
        <input
          className={`${fieldClass} mt-1 w-full`}
          value={staffName}
          onChange={(event) => setStaffName(event.target.value)}
          autoComplete="name"
        />
      </label>
      <p className="mt-1 text-xs text-[#00274c]/70">
        Saved on each red-flag acknowledgement.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={blueButton}
          disabled={pending === "call-next"}
          onClick={() => void runAction("call-next", "/api/rooms/call-next", {})}
        >
          {pending === "call-next" ? "Calling…" : "Call next"}
        </button>
        <p className="text-sm text-[#00274c]/70">
          Lowest ESI, then earliest arrival. An unacknowledged red flag that ranks first blocks the call.
        </p>
      </div>
      {actionError?.key === "call-next" ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}

      {loadError ? (
        <p className="mt-4 rounded-xl border border-[#00274c]/20 bg-white px-4 py-3 text-sm" role="alert">
          {board ? "Couldn’t refresh. Showing the last loaded board. " : ""}{loadError}
        </p>
      ) : null}

      <section className="mt-8 rounded-2xl border border-[#00274c]/15 bg-white p-4 sm:p-5" aria-labelledby="board-filter-heading">
        <h2 id="board-filter-heading" className="text-base font-semibold">Find a visit</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
          <label className="grid gap-1 text-sm font-medium">
            Patient name or check-in code
            <input
              type="search"
              className={fieldClass}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Clinic
            <select className={fieldClass} value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}>
              <option value="">All clinics</option>
              {MAIZE_LOCATIONS.map((location) => <option key={location.id}>{location.name.en}</option>)}
            </select>
          </label>
          <button type="button" className={outlineButton} disabled={!filtersActive} onClick={clearFilters}>
            Clear filters
          </button>
        </div>
        <p className="mt-3 text-sm text-[#00274c]/75" role="status">
          {board ? `Showing ${visiblePatients.length} of ${patients.length} visits.` : ""}
          {hiddenFlagCount > 0 ? ` ${hiddenFlagCount} ${hiddenFlagCount === 1 ? "visit with an unacknowledged red flag is" : "visits with unacknowledged red flags are"} outside these filters.` : ""}
        </p>
        {filtersActive ? <p className="mt-1 text-xs text-[#00274c]/70">Filters only change this list. Call next uses the full board.</p> : null}
      </section>

      {board && board.patients.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-[#00274c]/15 bg-white p-6 text-sm">
          No one is in the clinic right now.
        </p>
      ) : null}
      {board && patients.length > 0 && visiblePatients.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-[#00274c]/15 bg-white p-5 text-sm">No visits match these filters.</p>
      ) : null}

      <div className="mt-8 space-y-8">
        {groups.map((group) => (
          <section key={group.group}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#00274c]/70">
              {GROUP_LABEL[group.group]}
            </h2>
            <div className="mt-3 space-y-4">
              {group.patients.map((patient) => (
                <PatientCard
                  key={patient.id}
                  patient={patient}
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
  patient,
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
  patient: BoardPatient;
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
  const cardPending = pending != null && pending.includes(patient.id);

  return (
    <article
      className={`rounded-2xl border bg-white p-5 ${
        pinned ? "border-[#ffcb05] shadow-[inset_4px_0_0_#ffcb05]" : "border-[#00274c]/15"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">
            Queue {patient.queuePosition}
          </p>
          <h3 className="mt-1 text-xl font-semibold">{patient.name}</h3>
          {patient.locationName ? <p className="mt-1 text-sm">{patient.locationName}</p> : null}
          <p className="mt-1 text-sm text-[#00274c]/80">
            {patient.age != null ? `Age ${patient.age} · ` : ""}
            {statusLabel(patient.status)} · Arrived {formatWhen(patient.arrivedAt)} ET
            {patient.checkInCode ? ` · ${patient.checkInCode}` : ""}
          </p>
        </div>
        <EsiBadge level={patient.esiLevel} label={patient.esiLabel} />
      </div>

      <p className="mt-4 text-sm leading-relaxed">{patient.symptoms}</p>
      <p className="mt-3 text-sm leading-relaxed">
        <span className="font-semibold">Triage. </span>
        {patient.triageReason ?? "No triage note yet."}
      </p>
      <p className="mt-2 text-sm">
        <span className="font-semibold">Wait. </span>
        {patient.waitEstimateMin != null
          ? `About ${patient.waitEstimateMin} min`
          : "Not estimated"}
        {patient.roomName ? ` · ${patient.roomName}` : ""}
        {patient.providerName ? ` · ${patient.providerName}` : ""}
      </p>

      {pinned ? (
        <div className="mt-4 rounded-xl bg-[#ffcb05] px-4 py-3 text-[#00274c]">
          <p className="text-xs font-semibold uppercase tracking-wide">Red flag — pinned</p>
          <ul className="mt-2 space-y-2">
            {patient.unacknowledgedRedFlags.map((flag) => {
              const key = `ack:${patient.id}:${flag}`;
              return (
                <li key={flag} className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-medium">{flag}</span>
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

      {patient.redFlagAcks.some((ack) => ack.acknowledgedAt) ? (
        <ul className="mt-3 space-y-1 text-sm text-[#00274c]/80">
          {patient.redFlagAcks
            .filter((ack) => ack.acknowledgedAt)
            .map((ack) => (
              <li key={ack.flag}>
                {ack.flag} acknowledged by {ack.acknowledgedBy} at{" "}
                {formatWhen(ack.acknowledgedAt ?? "")} ET
              </li>
            ))}
        </ul>
      ) : null}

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
        {patient.status === "called" ? (
          <button type="button" className={blueButton} disabled={cardPending} onClick={onStart}>
            {pending === `start:${patient.id}` ? "Starting…" : "Start visit"}
          </button>
        ) : null}
        {patient.status === "in_progress" ? (
          <button type="button" className={blueButton} disabled={cardPending} onClick={onComplete}>
            {pending === `complete:${patient.id}` ? "Completing…" : "Complete visit"}
          </button>
        ) : null}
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
      {actionError?.key === `start:${patient.id}` ||
      actionError?.key === `complete:${patient.id}` ||
      actionError?.key === `left:${patient.id}` ? (
        <p className="mt-2 text-sm" role="alert">
          {actionError.message}
        </p>
      ) : null}

      <p className="mt-4">
        <Link
          href={`/staff/patients/${patient.id}`}
          className="text-sm font-semibold underline decoration-[#00274c]/40 underline-offset-4"
        >
          View visit
        </Link>
      </p>
    </article>
  );
}

function EsiBadge({ level, label }: { level: number | null; label: string | null }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#00274c] text-lg font-semibold text-[#ffcb05]">
        {level ?? "–"}
      </span>
      <span className="max-w-40 text-sm font-medium leading-snug">
        {label ?? "ESI not set"}
      </span>
    </div>
  );
}
