"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import type { StaffEventJson, StaffPatientResponse } from "@/lib/staff/boardOrder";

import { asRecord, formatWhen, statusLabel } from "./format";

export function VisitDetail({ patientId }: { patientId: string }) {
  const [detail, setDetail] = useState<StaffPatientResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  }, [patientId]);

  if (error && !detail) {
    return (
      <section className="rounded-2xl border border-[#00274c]/15 bg-white p-6">
        <h1 className="text-2xl font-semibold">Visit</h1>
        <p className="mt-3 text-sm" role="alert">
          {error}
        </p>
        <p className="mt-4">
          <Link href="/staff" className="text-sm font-semibold underline">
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

  return (
    <div>
      <p>
        <Link href="/staff" className="text-sm font-semibold underline decoration-[#00274c]/40 underline-offset-4">
          Back to the board
        </Link>
      </p>
      <h1 className="mt-3 text-2xl font-semibold">{patient.name}</h1>
      <p className="mt-2 text-sm text-[#00274c]/75">
        Read only. Acknowledge a red flag or change ESI on the live board. Refreshes every 3 seconds.
      </p>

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

function show(value: unknown): string {
  if (value == null || value === "") return "unset";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "recorded";
}
