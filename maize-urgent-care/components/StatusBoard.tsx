"use client";

import { useEffect, useState } from "react";

type TimelineStep = {
  status: string;
  label: string;
  state: "done" | "current" | "upcoming";
};

type StatusPayload = {
  id: string;
  name: string;
  status: string;
  esiLabel: string | null;
  statusPageText: string | null;
  waitEstimateMin: number | null;
  queuePosition: number | null;
  roomName: string | null;
  avs: string | null;
  dischargeInstructions: string | null;
  followUpBookedAt: string | null;
  disclaimer: string;
  reviewing: boolean;
  timeline: TimelineStep[];
};

export function StatusBoard({
  patientId,
  initial,
}: {
  patientId: string;
  initial: StatusPayload | null;
}) {
  const [status, setStatus] = useState<StatusPayload | null>(initial);
  const [missing, setMissing] = useState(initial == null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(`/api/patients/${patientId}`, { cache: "no-store" });
        if (response.status === 404) {
          if (!cancelled) setMissing(true);
          return;
        }
        if (!response.ok) return;
        const body = (await response.json()) as StatusPayload;
        if (!cancelled) setStatus(body);
      } catch {
        /* Keep the last good status on a blip. */
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [patientId]);

  if (missing) {
    return (
      <main className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8 lg:px-10 text-[#00274C]">
        <h1 className="font-serif text-3xl">We can&apos;t find that visit.</h1>
      </main>
    );
  }

  if (!status) {
    return (
      <main className="mx-auto w-full max-w-4xl px-5 py-16 sm:px-8 lg:px-10 text-[#00274C]">
        <p className="text-sm font-semibold tracking-[0.16em]">MAIZE</p>
        <h1 className="mt-4 font-serif text-3xl">Opening your visit…</h1>
      </main>
    );
  }

  const place =
    status.queuePosition == null
      ? null
      : status.queuePosition === 1
        ? "You are next in line."
        : `You are number ${status.queuePosition} in line.`;

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl px-5 py-8 sm:px-8 lg:px-10 lg:py-12 text-[#00274C]">
      <p className="text-xs font-semibold tracking-[0.18em]">YOUR VISIT</p>
      <h1 className="mt-3 font-serif text-4xl">{status.name}</h1>

      {status.reviewing ? (
        <section className="mt-6 rounded-3xl bg-[#00274C] px-5 py-6 sm:px-8 sm:py-8 text-[#FFCB05]">
          <p className="text-xs font-semibold tracking-[0.16em]">RIGHT NOW</p>
          <p className="mt-2 font-serif text-3xl leading-tight">
            Grok is reviewing your symptoms
          </p>
        </section>
      ) : (
        <section className="mt-6 rounded-3xl bg-[#FFCB05] px-5 py-6 sm:px-8 sm:py-8">
          <p className="text-xs font-semibold tracking-[0.16em]">STATUS</p>
          <p className="mt-2 font-serif text-3xl leading-tight">
            {status.esiLabel ?? status.status.replaceAll("_", " ")}
          </p>
          {place ? <p className="mt-3 text-lg">{place}</p> : null}
          {status.waitEstimateMin != null && status.queuePosition != null ? (
            <p className="mt-1 text-sm">About {status.waitEstimateMin} minutes.</p>
          ) : null}
          {status.roomName && (status.status === "called" || status.status === "in_progress") ? (
            <p className="mt-4 text-2xl font-semibold">Go to {status.roomName}.</p>
          ) : null}
        </section>
      )}

      {status.statusPageText ? (
        <p className="mt-5 text-base leading-relaxed">{status.statusPageText}</p>
      ) : null}

      <ol className="mt-8 grid gap-3 rounded-2xl bg-white p-5 sm:grid-cols-2 sm:p-6">
        {status.timeline.map((step) => (
          <li key={step.status} className="flex items-center gap-3">
            <span
              className={`h-3 w-3 rounded-full ${
                step.state === "upcoming" ? "bg-[#00274C]/20" : "bg-[#00274C]"
              }`}
            />
            <span className={step.state === "current" ? "font-semibold" : "text-[#00274C]/70"}>
              {step.label}
              {step.state === "current" ? " · now" : ""}
            </span>
          </li>
        ))}
      </ol>

      {status.avs ? (
        <section className="mt-8 rounded-3xl bg-white p-5">
          <h2 className="font-serif text-2xl">After your visit</h2>
          <p className="mt-3 leading-relaxed">{status.avs}</p>
          {status.dischargeInstructions ? (
            <p className="mt-3 text-sm leading-relaxed">{status.dischargeInstructions}</p>
          ) : null}
        </section>
      ) : null}

      {status.followUpBookedAt ? (
        <section className="mt-4 rounded-3xl border border-[#00274C]/15 bg-white p-5">
          <h2 className="font-serif text-2xl">Follow-up</h2>
          <p className="mt-2">
            {new Date(status.followUpBookedAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
        </section>
      ) : null}

      <p className="mt-8 text-sm leading-relaxed text-[#00274C]/70">{status.disclaimer}</p>
    </main>
  );
}
