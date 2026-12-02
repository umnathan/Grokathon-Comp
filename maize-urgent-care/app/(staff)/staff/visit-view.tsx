"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { StaffEventJson, StaffPatientResponse } from "@/lib/staff/boardOrder";
import { CARE_FOCUS } from "@/lib/careFocus";
import type { DoctorAvailability } from "@/lib/staff/providers";

import { sendJson } from "./api-client";
import { MessagesPanel } from "./messages-panel";
import { PatientPinPanel } from "./pin-panel";
import { IntakeCard } from "./intake-card";
import { asRecord, formatWhen, statusLabel } from "./format";
import { actorLabel, EsiBadge, PainPill, painScore } from "./ui";

type VisitJson = {
  id: string;
  avsDraft: string | null;
  avsFinal: string | null;
  avsApprovedAt: string | null;
  avsApprovedBy: string | null;
  dischargeInstructions: string | null;
  followUpSuggestedAt: string | null;
  followUpBookedAt: string | null;
  tasks: Array<{
    id: string;
    type: string;
    status: string;
    title: string;
    rationale: string;
    recommendedAction: string;
    expectedBenefit: string;
  }>;
};

export function VisitDetail({ patientId }: { patientId: string }) {
  const [detail, setDetail] = useState<StaffPatientResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visit, setVisit] = useState<VisitJson | null>(null);
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("Approved by front desk (synthetic).");
  const [leftReason, setLeftReason] = useState("walked_out");
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const loadedPatientId = detail?.patient.id;

  useEffect(() => {
    if (!loadedPatientId || window.location.hash !== "#staff-messages") return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById("staff-messages");
      heading?.scrollIntoView({ block: "start" });
      heading?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [loadedPatientId]);

  useEffect(() => {
    let ignore = false;

    async function load() {
      try {
        const response = await fetch(`/api/staff/patients/${patientId}`, { cache: "no-store" });
        const payload = (await response.json()) as StaffPatientResponse & { message?: string };
        if (!response.ok) {
          throw new Error(payload.message ?? "This visit was not found.");
        }
        if (!ignore) {
          setDetail(payload);
          setError(null);
        }
      } catch (loadError) {
        if (!ignore) {
          setError(loadError instanceof Error ? loadError.message : "This visit was not found.");
        }
      }
    }

    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [patientId, reloadToken]);

  useEffect(() => {
    const visitId = detail?.patient.visitId;
    if (!visitId) return;
    let ignore = false;
    async function loadVisitRecord() {
      const response = await fetch(`/api/visits/${visitId}`, { cache: "no-store" });
      if (!response.ok || ignore) return;
      const record = (await response.json()) as VisitJson;
      setVisit(record);
    }
    void loadVisitRecord();
    const timer = setInterval(() => void loadVisitRecord(), 3000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [detail?.patient.visitId, reloadToken]);

  useEffect(() => {
    if (visit?.avsDraft != null) setDraft(visit.avsDraft);
  }, [visit?.avsDraft]);

  async function run(key: string, url: string, method: "POST" | "PATCH", body: unknown) {
    setPending(key);
    setActionError(null);
    try {
      await sendJson(url, method, body);
      setReloadToken((value) => value + 1);
    } catch (action) {
      setActionError(action instanceof Error ? action.message : "That action did not apply.");
    } finally {
      setPending(null);
    }
  }

  if (error && !detail) {
    return (
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-6">
        <h1 className="text-2xl font-semibold">Visit</h1>
        <p className="mt-3 text-sm" role="alert">
          {error}
        </p>
        <p className="mt-4">
          <Link href="/staff/board" className="text-sm font-semibold underline">
            Back to the board
          </Link>
        </p>
      </section>
    );
  }

  if (!detail) {
    return <p className="text-sm">Loading the visit…</p>;
  }

  const { patient } = detail;
  const intake = detail.events.find(event=>event.type==="patient.checked_in");
  const intakeData = intake?.payload && typeof intake.payload === "object" ? intake.payload as Record<string,unknown> : {};

  return (
    <div>
      <p>
        <Link href="/staff/board" className="text-sm font-semibold underline decoration-[#00274c]/40 underline-offset-4">
          Back to the board
        </Link>
      </p>
      <section className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#00274c]/15 bg-white p-5">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            {patient.name} <EsiBadge level={patient.esiLevel} size="lg" />
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-sm font-semibold">{statusLabel(patient.status)}</span>
            <PainPill score={painScore(patient.symptoms)} />
          </h1>
          <p className="mt-1 text-sm text-[#00274c]/70">
            {patient.locationName} · {patient.checkInCode} · arrived {formatWhen(patient.arrivedAt)} ET
            {patient.roomName ? ` · ${patient.roomName}` : ""}{patient.providerName ? ` · ${patient.providerName}` : ""}
            {patient.queuePosition != null && ["waiting", "escalated"].includes(patient.status) ? ` · #${patient.queuePosition} in line` : ""}
          </p>
        </div>
        <VisitActions
          patientId={patient.id}
          locationId={patient.locationId}
          status={patient.status}
          pending={pending}
          leftReason={leftReason}
          onLeftReason={setLeftReason}
          onRun={(key, url, body) => void run(key, url, "POST", body)}
        />
      </section>
      {actionError ? (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900" role="alert">
          {actionError}
        </p>
      ) : null}
      {patient.unacknowledgedRedFlags.length ? (
        <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-900">
          🚩 Unacknowledged red flag: {patient.unacknowledgedRedFlags.join(", ")}. Acknowledge it on the board before this patient or anyone behind them can be called.
        </p>
      ) : null}
      <ReasoningNotes events={detail.events} />
      <IntakeCard payload={intakeData} submittedAt={intake?.occurredAt ?? null} bodyArea={patient.bodyArea} bodyView={patient.bodyView} symptoms={patient.symptoms} />
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <PatientPinPanel bodyArea={patient.bodyArea} bodyView={patient.bodyView} pin={patient.bodyPin} />
        <div className="space-y-4">
          <CareFocusControl
            key={`${patient.id}:${patient.careFocus}`}
            current={patient.careFocus}
            editable={["checked_in", "triaging", "waiting", "escalated"].includes(patient.status)}
            pending={pending}
            onSave={(careFocus) => void run("care-focus", `/api/staff/patients/${patient.id}`, "PATCH", { careFocus })}
          />
          {detail.doctorAvailability ? <DoctorMatch availability={detail.doctorAvailability} /> : null}
          <MessagesPanel patientId={patient.id} />
        </div>
      </div>
      {visit && (["in_progress", "completed"].includes(patient.status) || visit.avsDraft) ? (
        <AvsPanel
          visit={visit}
          events={detail.events}
          draft={draft}
          note={note}
          pending={pending}
          onDraft={setDraft}
          onNote={setNote}
          onSave={() =>
            void run("avs", `/api/visits/${visit.id}`, "PATCH", { avsDraft: draft })
          }
          onDecide={(taskId, decision) =>
            void run(
              `${decision}:${taskId}`,
              `/api/tasks/${taskId}/${decision}`,
              "POST",
              { note, decidedBy: "Front desk (synthetic)" },
            )
          }
        />
      ) : null}

      <dl className="mt-6 grid gap-4 rounded-2xl border border-[#00274c]/15 bg-white p-5 sm:grid-cols-2">
        <Fact label="Status" value={statusLabel(patient.status)} />
        <Fact label="Check-in" value={patient.checkInCode} />
        <Fact label="Age" value={patient.age == null ? "Not given" : String(patient.age)} />
        <Fact label="Arrived" value={`${formatWhen(patient.arrivedAt)} ET`} />
        <Fact
          label="ESI"
          value={
            patient.esiLevel == null
              ? "Not set"
              : `${patient.esiLevel} · ${patient.esiLabel ?? ""}`
          }
        />
        <Fact
          label="Original ESI"
          value={patient.esiLevelOriginal == null ? "Not set" : String(patient.esiLevelOriginal)}
        />
        <Fact label="ESI source" value={patient.esiSource ?? "Not set"} />
        <Fact
          label="Wait"
          value={patient.waitEstimateMin == null ? "Not estimated" : `About ${patient.waitEstimateMin} min`}
        />
        <Fact label="Room" value={patient.roomName ?? "Not assigned"} />
        <Fact label="Provider" value={patient.providerName ?? "Not assigned"} />
        <Fact label="Body area" value={bodyLabel(patient.bodyArea, patient.bodyView)} />
        <Fact label="Recommended role" value={patient.recommendedRole ?? "Not set"} />
        <Fact label="Queue place" value={patient.queuePosition == null ? "Not on the live board" : String(patient.queuePosition)} />
        <Fact label="Symptoms" value={patient.symptoms} wide />
        <Fact label="Triage" value={patient.triageReason ?? "No triage note yet."} wide />
        <Fact label="Status line" value={patient.statusPageText ?? "No status line yet."} wide />
      </dl>

      <section className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-5">
        <h2 className="text-lg font-semibold">Red flags</h2>
        {patient.redFlagAcks.length === 0 && patient.redFlags.length === 0 ? (
          <p className="mt-2 text-sm text-[#00274c]/75">None recorded.</p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {(patient.redFlagAcks.length > 0 ? patient.redFlagAcks : patient.redFlags.map((flag) => ({
              flag,
              acknowledgedBy: null,
              acknowledgedAt: null,
            }))).map((ack) => (
              <li key={ack.flag}>
                <span className="font-medium">{ack.flag}</span>
                {ack.acknowledgedAt ? (
                  <span className="text-[#00274c]/75">
                    {" "}
                    — acknowledged by {ack.acknowledgedBy} at {formatWhen(ack.acknowledgedAt)} ET
                  </span>
                ) : (
                  <span className="text-[#00274c]/75"> — not acknowledged</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-5">
        <h2 className="text-lg font-semibold">Event log</h2>
        {detail.events.length === 0 ? (
          <p className="mt-2 text-sm text-[#00274c]/75">No events yet.</p>
        ) : (
          <ol className="mt-3 space-y-3">
            {detail.events.map((event) => (
              <li key={event.id} className="border-t border-[#00274c]/10 pt-3 first:border-t-0 first:pt-0">
                <p className="text-sm font-semibold">{event.type}</p>
                <p className="mt-1 text-sm leading-relaxed">{eventSummary(event)}</p>
                <p className="mt-1 text-xs text-[#00274c]/60">
                  {event.actor} · {formatWhen(event.occurredAt)} ET
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function DoctorMatch({ availability }: { availability: DoctorAvailability }) {
  const { careFocus, counts } = availability;
  const available = counts.available ?? 0;
  const otherStatuses = (["with_patient", "late", "off"] as const).flatMap((status) =>
    counts[status] ? [`${counts[status]} ${status === "with_patient" ? "with patients" : statusLabel(status).toLowerCase()}`] : [],
  );
  const explanation = available > 0
    ? `${available} matching ${available === 1 ? "doctor available" : "doctors available"} at this clinic.`
    : otherStatuses.length
      ? `No matching doctor is available right now. ${otherStatuses.join(" · ")}.`
      : "No doctor at this clinic is listed for this care focus.";
  return (
    <section className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#00274c]/15 bg-slate-50 px-4 py-3 text-sm" aria-label="Doctor match">
      <div><p className="font-semibold">Doctor match · {CARE_FOCUS[careFocus]}</p><p className="mt-1">{explanation}</p></div>
      <Link href="/staff/doctors" className="font-semibold underline underline-offset-4">View doctor roster</Link>
    </section>
  );
}

function CareFocusControl({ current, editable, pending, onSave }: {
  current: string | null;
  editable: boolean;
  pending: string | null;
  onSave: (value: string | null) => void;
}) {
  const [selection, setSelection] = useState(current ?? "");
  if (!editable) return null;
  return (
    <form className="mt-4 rounded-xl border border-[#00274c]/15 bg-white px-4 py-3" onSubmit={(event) => {
      event.preventDefault();
      onSave(selection || null);
    }}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm font-semibold">
          Demo care focus
          <select className="rounded-lg border border-slate-300 bg-white px-3 py-2" value={selection} onChange={(event) => setSelection(event.target.value)}>
            <option value="">No preference · general care</option>
            {Object.entries(CARE_FOCUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="submit" disabled={pending !== null || selection === (current ?? "")} className="rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60">
          {pending === "care-focus" ? "Saving…" : "Save care focus"}
        </button>
      </div>
      <p className="mt-2 text-xs text-[#00274c]/75">Call next matches this preference to fictional staff at this clinic.</p>
    </form>
  );
}

function Fact({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">{label}</dt>
      <dd className="mt-1 text-sm leading-relaxed">{value}</dd>
    </div>
  );
}

function bodyLabel(area: string | null, view: string | null): string {
  if (!area && !view) return "Not recorded";
  if (area && view) return `${area} (${view})`;
  return area ?? view ?? "Not recorded";
}

function eventSummary(event: StaffEventJson): string {
  const payload = asRecord(event.payload);
  if (event.type === "esi.overridden") {
    return `Original ESI ${show(payload.original)} kept. Current ESI is ${show(payload.new)}.`;
  }
  if (event.type === "redflag.acknowledged") {
    return `${show(payload.flag)} acknowledged by ${show(payload.acknowledged_by)}.`;
  }
  if (event.type === "triage.written") {
    return `ESI ${show(payload.esi_level)}, ${show(payload.from_status)} to ${show(payload.to_status)}.`;
  }
  if (event.type === "patient.checked_in") {
    return `Check-in ${show(payload.check_in_code)}.`;
  }
  if (event.type === "room.down") {
    return `${show(payload.issue)}. Reason: ${show(payload.reason)}.`;
  }
  if (event.type === "room.available") {
    return `Room became available from ${show(payload.from_status)}.`;
  }
  return "Recorded.";
}

function VisitActions({
  patientId,
  locationId,
  status,
  pending,
  leftReason,
  onLeftReason,
  onRun,
}: {
  patientId: string;
  locationId: string;
  status: string;
  pending: string | null;
  leftReason: string;
  onLeftReason: (value: string) => void;
  onRun: (key: string, url: string, body: unknown) => void;
}) {
  const canLeave = ["checked_in", "triaging", "waiting", "called", "escalated", "in_progress"].includes(
    status,
  );
  if (status !== "called" && status !== "in_progress" && !canLeave) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "waiting" || status === "escalated" ? (
        <button
          type="button"
          className={blueButton}
          disabled={pending !== null}
          onClick={() => onRun("call", "/api/rooms/call-next", { locationId, patientId })}
        >
          {pending === "call" ? "Calling…" : "Call to a room"}
        </button>
      ) : null}
      {status === "called" ? (
        <button
          type="button"
          className={blueButton}
          disabled={pending !== null}
          onClick={() => onRun("start", `/api/staff/patients/${patientId}/start`, {})}
        >
          {pending === "start" ? "Starting…" : "Start visit"}
        </button>
      ) : null}
      {status === "in_progress" ? (
        <button
          type="button"
          className={blueButton}
          disabled={pending !== null}
          onClick={() => onRun("complete", `/api/staff/patients/${patientId}/complete`, {})}
        >
          {pending === "complete" ? "Completing…" : "Complete visit"}
        </button>
      ) : null}
      {canLeave ? (
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-full border border-[#00274c]/25 px-4 py-2 text-sm font-semibold hover:bg-slate-50">Mark left…</summary>
          <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl border border-[#00274c]/15 bg-white p-3 shadow-lg">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onRun("left", `/api/staff/patients/${patientId}/left`, { leftReason });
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
          <button type="submit" className={outlineButton} disabled={pending !== null}>
            {pending === "left" ? "Saving…" : "Mark left"}
          </button>
        </form>
          </div>
        </details>
      ) : null}
    </div>
  );
}

function AvsPanel({
  visit,
  events,
  draft,
  note,
  pending,
  onDraft,
  onNote,
  onSave,
  onDecide,
}: {
  visit: VisitJson;
  events: StaffEventJson[];
  draft: string;
  note: string;
  pending: string | null;
  onDraft: (value: string) => void;
  onNote: (value: string) => void;
  onSave: () => void;
  onDecide: (taskId: string, decision: "approve" | "reject") => void;
}) {
  const openTasks = visit.tasks.filter(
    (task) =>
      task.status === "pending" &&
      (task.type === "publish_avs" ||
        task.type === "book_followup" ||
        task.type === "reassign_provider" ||
        task.type === "escalate_beyond_notify"),
  );
  return (
    <section className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-5">
      <h2 className="text-lg font-semibold">After-visit summary</h2>
      <p className="mt-1 text-sm text-[#00274c]/70">
        This is not a diagnosis. If this is an emergency call 911.
      </p>
      <DischargeProgress events={events} visit={visit} />
      {visit.avsApprovedAt ? (
        <p className="mt-3 text-sm leading-relaxed">{visit.avsFinal}</p>
      ) : visit.avsDraft ? (
        <form
          className="mt-3 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          <label className="block text-sm font-medium">
            Draft
            <textarea
              className={`${fieldClass} mt-1 min-h-28 w-full`}
              value={draft}
              onChange={(event) => onDraft(event.target.value)}
            />
          </label>
          <button type="submit" className={outlineButton} disabled={pending === "avs"}>
            {pending === "avs" ? "Saving…" : "Save draft"}
          </button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-[#00274c]/70">
          The summary appears here after the visit is completed.
        </p>
      )}
      {visit.dischargeInstructions ? (
        <p className="mt-3 text-sm">
          <span className="font-semibold">Instructions. </span>
          {visit.dischargeInstructions}
        </p>
      ) : null}
      {visit.followUpSuggestedAt ? (
        <p className="mt-2 text-sm">
          <span className="font-semibold">Suggested follow-up. </span>
          {formatWhen(visit.followUpSuggestedAt)} ET
          {visit.followUpBookedAt ? ` · booked ${formatWhen(visit.followUpBookedAt)} ET` : ""}
        </p>
      ) : null}
      {openTasks.length > 0 ? (
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium">
            Decision note
            <input
              className={`${fieldClass} mt-1 w-full`}
              value={note}
              onChange={(event) => onNote(event.target.value)}
            />
          </label>
          {openTasks.map((task) => (
            <article key={task.id} className="rounded-xl bg-[#f6f4ef] p-4">
              <h3 className="font-semibold">{task.title}</h3>
              <p className="mt-1 text-sm">{task.rationale}</p>
              <p className="mt-2 text-sm">
                <span className="font-semibold">Do this. </span>
                {task.recommendedAction}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={blueButton}
                  disabled={pending !== null}
                  onClick={() => onDecide(task.id, "approve")}
                >
                  {pending === `approve:${task.id}` ? "Approving…" : "Approve"}
                </button>
                <button
                  type="button"
                  className={outlineButton}
                  disabled={pending !== null}
                  onClick={() => onDecide(task.id, "reject")}
                >
                  {pending === `reject:${task.id}` ? "Rejecting…" : "Reject"}
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function DischargeProgress({ events, visit }: { events: StaffEventJson[]; visit: VisitJson }) {
  const requested = events.find((event) => event.type === "visit.completed");
  const drafted = events.findLast((event) => event.type === "avs.drafted");
  const published = events.findLast((event) => event.type === "avs.approved");
  const hasPublished = Boolean(visit.avsApprovedAt || published);
  const hasDraft = Boolean(visit.avsDraft || drafted || hasPublished);
  const draftSource = drafted?.idempotencyKey.startsWith("hist:") ? "Simulated Grok · sample history"
    : drafted?.actor === "grok_comp_bot_2" ? "Grok · Discharge"
    : drafted?.actor === "system" ? "App fallback"
    : drafted?.actor === "staff" ? "Staff" : "Source unavailable";
  const steps = [
    { label: "Draft requested", date: requested?.occurredAt, complete: Boolean(requested || hasDraft), note: "On visit completion" },
    { label: "Draft ready", date: drafted?.occurredAt, complete: hasDraft, note: hasDraft ? draftSource : "Awaiting draft" },
    { label: "Published to patient", date: visit.avsApprovedAt ?? published?.occurredAt, complete: hasPublished, note: hasPublished ? "Approved by staff" : "Requires staff approval" },
  ];
  return (
    <ol aria-label="Discharge workflow status" className="mt-3 grid gap-2 rounded-xl bg-slate-50 p-2 sm:grid-cols-3">
      {steps.map(({ label, date, complete, note }) => (
        <li key={label} className="min-w-0 rounded-lg border border-[#00274c]/10 bg-white px-3 py-2">
          <p className="text-xs font-semibold">{label}</p>
          <p className={`mt-1 text-xs ${complete ? "font-medium text-[#00274c]" : "text-[#00274c]/70"}`}>
            {complete ? <><span aria-hidden="true">✓ </span><span className="sr-only">Complete. </span></> : null}
            {note}
          </p>
          {date ? <time className="mt-1 block text-xs text-[#00274c]/70" dateTime={date}>{formatWhen(date)} ET</time> : null}
        </li>
      ))}
    </ol>
  );
}

const fieldClass =
  "rounded-lg border border-[#00274c]/20 bg-white px-3 py-2 text-sm text-[#00274c]";
const blueButton =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";
const outlineButton =
  "rounded-full border border-[#00274c] bg-white px-4 py-2 text-sm font-semibold text-[#00274c] disabled:opacity-60";

function show(value: unknown): string {
  if (value == null || value === "") return "unset";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "recorded";
}

/** Grok's own explanation of its triage and discharge decisions, or the fallback's rule, for staff to check. */
function ReasoningNotes({ events }: { events: StaffEventJson[] }) {
  const notes = (["triage.written", "avs.drafted"] as const).flatMap((type) => {
    const event = [...events].reverse().find((e) => e.type === type);
    const payload = event ? asRecord(event.payload) : {};
    const text = typeof payload.reasoning === "string" ? payload.reasoning : null;
    return event && text ? [{ type, text, actor: event.actor, at: event.occurredAt }] : [];
  });
  if (!notes.length) return null;
  return (
    <section className="mt-5 rounded-2xl border border-[#ffcb05] bg-[#ffcb05]/10 p-5" aria-labelledby="grok-reasoning">
      <h2 id="grok-reasoning" className="font-semibold">🧠 Grok&apos;s reasoning</h2>
      <ul className="mt-3 space-y-3">
        {notes.map((note) => {
          const who = actorLabel(note.actor);
          return (
            <li key={note.type} className="rounded-xl bg-white p-3 text-sm">
              <p className="flex flex-wrap items-center gap-2 text-xs text-[#00274c]/65">
                <span className="font-semibold text-[#00274c]">{note.type === "triage.written" ? "Triage" : "Discharge summary"}</span>
                <span className={`rounded-full px-2 py-0.5 font-semibold ${who.tone}`}>{who.text}</span>
                {formatWhen(note.at)} ET
              </p>
              <p className="mt-1 leading-relaxed">{note.text}</p>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-[#00274c]/60">Disagree? Change the ESI on the board or edit the summary before approving.</p>
    </section>
  );
}
