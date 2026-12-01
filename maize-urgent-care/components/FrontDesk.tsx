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
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-12 lg:py-12">
      <header className="flex items-center justify-between">
        <p className="text-sm font-semibold tracking-[0.18em] text-[#00274C]">
          MAIZE
        </p>
        <span className="rounded-full bg-[#FFCB05] px-3 py-1 text-xs font-semibold text-[#00274C]">
          Urgent care
        </span>
      </header>

      <div className="mt-10 grid items-center gap-6 lg:grid-cols-2 lg:gap-12">
      <section>
        <h1 className="font-serif text-4xl leading-tight sm:text-5xl lg:text-6xl text-[#00274C]">
          Get care. Skip the paperwork.
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-[#00274C]/80">
          Check in from your phone and follow your visit in real time.
        </p>
      </section>

      <section className="rounded-3xl bg-[#00274C] px-5 py-6 text-[#FFCB05]">
        <p className="text-xs font-semibold tracking-[0.16em]">LIVE WAIT</p>
        <p className="mt-2 font-serif text-3xl leading-tight">{line}</p>
        {wait && wait.queueCount > 0 ? (
          <p className="mt-2 text-sm text-[#FFCB05]/80">
            {wait.queueCount} {wait.queueCount === 1 ? "person" : "people"} currently in line.
          </p>
        ) : null}
      </section>
      </div>

      <Link
        href="/check-in"
        className="mt-8 block rounded-full lg:max-w-md bg-[#FFCB05] px-6 py-4 text-center text-lg font-semibold text-[#00274C]"
      >
        Start check-in →
      </Link>

      <section className="mt-8 grid grid-cols-3 gap-2 sm:gap-4" aria-label="How it works">
        {[["01", "Check in"], ["02", "Track your visit"], ["03", "Review summary"]].map(([number, label]) => (
          <div key={number} className="rounded-2xl border border-[#00274C]/15 bg-white p-3 text-center sm:p-6">
            <p className="text-xs font-bold text-[#00274C]/65">{number}</p>
            <p className="mt-1 text-sm font-semibold text-[#00274C]">{label}</p>
          </div>
        ))}
      </section>

      <section className="mt-8">
        <p className="mb-2 text-xs font-semibold text-[#00274C]/70">Hackathon demo · Synthetic data only</p>
        <h2 className="text-sm font-semibold tracking-[0.16em] text-[#00274C]">DEMO VISITS</h2>
        {visits.length === 0 ? (
          <p className="mt-2 text-sm text-[#00274C]/70">No visits yet.</p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visits.map((visit) => (
              <li key={visit.id} className="rounded-xl border border-[#00274C]/15 bg-white p-4">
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
        Demonstration only. Do not enter real patient information. This is not a diagnosis. If this is an emergency call 911.
      </p>
    </main>
  );
}
