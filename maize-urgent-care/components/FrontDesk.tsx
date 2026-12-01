"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LanguageSwitch, usePatientLanguage } from "./PatientLanguage";

type Wait = { queueCount: number; waitEstimateMin: number | null };
type VisitLink = { id: string; name: string; status: string };

export function FrontDesk() {
  const { language, chooseLanguage, tr } = usePatientLanguage();
  const [savedVisit,setSavedVisit]=useState<string|null>(null);
  useEffect(()=>{try{setSavedVisit(sessionStorage.getItem("maize-last-visit"));}catch{}},[]);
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
      ? tr("Checking the board…")
      : wait.queueCount === 0
        ? tr("No one is waiting right now.")
        : minutes === 0
          ? tr("The next opening is immediate.")
          : minutes == null
            ? language==="es"?`Hay ${wait.queueCount} ${wait.queueCount===1?"persona":"personas"} delante.`:`${wait.queueCount} ${wait.queueCount === 1 ? "person is" : "people are"} ahead.`
            : language==="es"?`Aproximadamente ${minutes} min para la próxima consulta.`:`About ${minutes} min for the next opening.`;

  return (
    <main lang={language} className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-12 lg:py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tracking-[0.18em] text-[#00274C]">
          MAIZE
        </p>
        <span className="rounded-full bg-[#FFCB05] px-3 py-1 text-xs font-semibold text-[#00274C]">
          {tr("Urgent care")}
        </span>
        <LanguageSwitch language={language} onChange={chooseLanguage}/>
      </header>

      <div className="mt-10 grid items-center gap-6 lg:grid-cols-2 lg:gap-12">
      <section>
        <h1 className="font-serif text-4xl leading-tight sm:text-5xl lg:text-6xl text-[#00274C]">
          {tr("Get care. Skip the paperwork.")}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-[#00274C]/80">
          {tr("Check in from your phone and follow your visit in real time.")}
        </p>
      </section>

      <section className="rounded-3xl bg-[#00274C] px-5 py-6 text-[#FFCB05]">
        <p className="text-xs font-semibold tracking-[0.16em]">{tr("LIVE WAIT")}</p>
        <p className="mt-2 font-serif text-3xl leading-tight">{line}</p>
        {wait && wait.queueCount > 0 ? (
          <p className="mt-2 text-sm text-[#FFCB05]/80">
            {language==="es"?`${wait.queueCount} ${wait.queueCount===1?"persona":"personas"} en espera.`:`${wait.queueCount} ${wait.queueCount===1?"person":"people"} currently in line.`}
          </p>
        ) : null}
      </section>
      </div>

      <Link
        href="/check-in"
        className="mt-8 block rounded-full lg:max-w-md bg-[#FFCB05] px-6 py-4 text-center text-lg font-semibold text-[#00274C]"
      >
        {tr("Start check-in →")}
      </Link>

      {savedVisit?<section className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#00274C]/20 bg-white p-4">
        <div><h2 className="font-semibold">{language==="es"?"Continuar tu visita":"Resume your visit"}</h2><p className="text-sm text-[#00274C]/70">{language==="es"?"Abre la visita guardada en esta pestaña.":"Reopen the visit saved in this tab."}</p></div>
        <Link href={"/patients/"+encodeURIComponent(savedVisit)} className="rounded-full bg-[#00274C] px-4 py-2 text-sm font-semibold text-white">{language==="es"?"Abrir visita":"Open visit"}</Link>
        <button type="button" onClick={()=>{try{sessionStorage.removeItem("maize-last-visit");}catch{}setSavedVisit(null);}} className="text-sm underline">{language==="es"?"Olvidar":"Forget visit"}</button>
      </section>:null}
      <section className="mt-8 grid grid-cols-3 gap-2 sm:gap-4" aria-label={tr("How it works")}>
        {[["01", "Check in"], ["02", "Track your visit"], ["03", "Review summary"]].map(([number, label]) => (
          <div key={number} className="rounded-2xl border border-[#00274C]/15 bg-white p-3 text-center sm:p-6">
            <p className="text-xs font-bold text-[#00274C]/65">{number}</p>
            <p className="mt-1 text-sm font-semibold text-[#00274C]">{tr(label)}</p>
          </div>
        ))}
      </section>

      <details className="mt-8 rounded-2xl border border-[#00274C]/15 bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold">{language==="es"?"Visitas de demostración":"Demo visit directory"}</summary>
        <p className="mb-2 mt-3 text-xs font-semibold text-[#00274C]/70">{tr("Hackathon demo · Synthetic data only")}</p>
        <h2 className="text-sm font-semibold tracking-[0.16em] text-[#00274C]">{tr("DEMO VISITS")}</h2>
        {visits.length === 0 ? (
          <p className="mt-2 text-sm text-[#00274C]/70">{tr("No visits yet.")}</p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visits.map((visit) => (
              <li key={visit.id} className="rounded-xl border border-[#00274C]/15 bg-white p-4">
                <Link href={`/patients/${visit.id}`} className="text-base font-semibold text-[#00274C] underline">
                  {visit.name}
                </Link>
                <span className="text-sm text-[#00274C]/70"> · {language==="es"?tr(visit.status):visit.status.replaceAll("_", " ")}</span>
              </li>
            ))}
          </ul>
        )}
      </details>

      <p className="mt-6 text-sm leading-relaxed text-[#00274C]/70">
        {tr("Demonstration only. Do not enter real patient information. This is not a diagnosis. If this is an emergency call 911.")}
      </p>
    </main>
  );
}
