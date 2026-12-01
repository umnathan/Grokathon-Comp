"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Wait = { queueCount: number; waitEstimateMin: number | null };
type VisitLink = { id: string; name: string; status: string };

export function FrontDesk() {
  const [wait, setWait] = useState<Wait | null>(null);
  const [visits, setVisits] = useState<VisitLink[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/wait-estimate", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as Wait;
        if (!cancelled) setWait(body);
      } catch {
        /* The desk still works if the estimate is briefly unreachable. */
      }
    }
    async function loadVisits() {
      try {
        const response = await fetch("/api/patients", { cache: "no-store" });
        if (!response.ok) return;
        const body = (await response.json()) as { patients?: VisitLink[] };
        if (!cancelled) setVisits(body.patients ?? []);
      } catch {
        /* The desk still works if the visit list is briefly unreachable. */
      }
    }
    void load();
    void loadVisits();
    const timer = window.setInterval(() => {
      void load();
      void loadVisits();
    }, 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const minutes = wait?.waitEstimateMin;
  const line =
    wait == null
      ? "Checking the board…"
      : wait.queueCount === 0
        ? "No one is waiting right now."
        : minutes === 0
          ? "The next opening is immediate."
          : minutes == null
            ? `${wait.queueCount} ${wait.queueCount === 1 ? "person is" : "people are"} ahead.`
            : `About ${minutes} min for the next opening.`;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-5 py-8">
      <header className="flex items-center justify-between">
        <p className="text-sm font-semibold tracking-[0.18em] text-[#00274C]">
          MAIZE
        </p>
        <span className="rounded-full bg-[#FFCB05] px-3 py-1 text-xs font-semibold text-[#00274C]">
          Urgent care
        </span>
      </header>

      <section className="mt-10">
        <h1 className="font-serif text-4xl leading-tight text-[#00274C]">
          Check in before you sit down.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-[#00274C]/80">
          Doctors treat patients. Grok Bot runs everything else.
        </p>
      </section>

      <section className="mt-8 rounded-3xl bg-[#00274C] px-5 py-6 text-[#FFCB05]">
        <p className="text-xs font-semibold tracking-[0.16em]">LIVE WAIT</p>
        <p className="mt-2 font-serif text-3xl leading-tight">{line}</p>
        {wait && wait.queueCount > 0 ? (
          <p className="mt-2 text-sm text-[#FFCB05]/80">
            {wait.queueCount} {wait.queueCount === 1 ? "person" : "people"} currently in line.
          </p>
        ) : null}
      </section>

      <Link
        href="/check-in"
        className="mt-8 block rounded-full bg-[#FFCB05] px-6 py-4 text-center text-lg font-semibold text-[#00274C]"
      >
        Check in
      </Link>

      <section className="mt-8">
        <h2 className="text-sm font-semibold tracking-[0.16em] text-[#00274C]">VISITS</h2>
        {visits.length === 0 ? (
          <p className="mt-2 text-sm text-[#00274C]/70">No visits yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {visits.map((visit) => (
              <li key={visit.id}>
                <Link href={`/patients/${visit.id}`} className="text-base font-semibold text-[#00274C] underline">
                  {visit.name}
                </Link>
                <span className="text-sm text-[#00274C]/70"> · {visit.status.replaceAll("_", " ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="mt-6 text-sm leading-relaxed text-[#00274C]/70">
        This is not a diagnosis. If this is an emergency call 911.
      </p>
    </main>
  );
}
