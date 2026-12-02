"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MAIZE_LOCATIONS, type LocationWait } from "@/lib/locations";
import { LanguageSwitch, usePatientLanguage } from "./PatientLanguage";

type Wait = { generatedAt: string; locations: (LocationWait & { walkInWaitMin: number | null })[] };
type VisitLink = { id: string; name: string; status: string };

export function FrontDesk() {
  const { language, chooseLanguage, tr } = usePatientLanguage();
  const [savedVisit,setSavedVisit]=useState<string|null>(null);
  useEffect(()=>{try{setSavedVisit(sessionStorage.getItem("maize-last-visit"));}catch{}},[]);
  const [wait, setWait] = useState<Wait | null>(null);
  const [waitUnavailable, setWaitUnavailable] = useState(false);
  const [visits, setVisits] = useState<VisitLink[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/wait-estimate", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load wait estimates.");
        const body = (await response.json()) as Wait;
        if (!cancelled) {
          setWait(body);
          setWaitUnavailable(false);
        }
      } catch {
        if (!cancelled) setWaitUnavailable(true);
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

  const es = language === "es";
  const updatedAt = wait ? new Intl.DateTimeFormat(es ? "es-US" : "en-US", {
    hour: "numeric", minute: "2-digit", timeZone: "America/Detroit",
  }).format(new Date(wait.generatedAt)) : null;

  return (
    <main lang={language} className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-12 lg:py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-bold uppercase tracking-[0.18em]">{es ? "Clínicas ficticias" : "Fictional clinics"}</p>
        <LanguageSwitch language={language} onChange={chooseLanguage}/>
      </header>

      <section className="mt-8">
        <h1 className="mt-5 max-w-xl font-serif text-4xl leading-[1.05] sm:text-5xl lg:text-6xl text-[#00274C]">
          {tr("Get care. Skip the paperwork.")}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-[#00274C]/80">
          {tr("Check in from your phone and follow your visit in real time.")}
        </p>
      </section>

      <section className="mt-8" aria-labelledby="maize-locations">
        <h2 id="maize-locations" className="font-serif text-3xl">{es ? "Elige una clínica" : "Choose a location"}</h2>
        <p className="mt-2 max-w-2xl text-sm text-[#00274C]/80">
          {es ? "Compara las estimaciones para una nueva llegada. Tu espera puede variar según la urgencia y la disponibilidad del personal." : "Compare estimates for new arrivals. Your wait may vary by urgency and staff availability."}
        </p>
        {waitUnavailable ? <p role="status" className="mt-3 text-sm">{es ? "No se pudo actualizar la fila. Mostramos los últimos datos disponibles." : "The queue couldn’t refresh. Any figures shown are from the last update."}</p> : null}
        <ul className="mt-4 grid gap-4 md:grid-cols-3">
          {MAIZE_LOCATIONS.map((location) => {
            const queue = wait?.locations.find((entry) => entry.locationId === location.id);
            const minutes = queue?.walkInWaitMin;
            return (
              <li key={location.id} className="premium-navy flex flex-col p-5 sm:p-6">
                <h3 className="font-serif text-2xl">{location.name[language]}</h3>
                <p className="mt-1 text-sm text-white/80">{es ? "Horario diario de demostración" : "Daily demo hours"} · {location.hours[language]}</p>
                <div className="my-4 border-t border-white/20 pt-4">
                  {!queue ? (
                    waitUnavailable ? <p>{es ? "Fila no disponible" : "Queue unavailable"}</p> : <p className="premium-skeleton h-6 w-3/4"><span className="sr-only">{tr("Checking the board…")}</span></p>
                  ) : (
                    <>
                      <p className="text-xs text-white/85">{es ? "Espera estimada para una nueva llegada" : "Estimated wait for a new walk-in"}</p>
                      <p className="mt-1 font-semibold text-[#FFCB05]">
                        {minutes == null ? (es ? "Estimación no disponible" : "Estimate unavailable")
                          : minutes <= 5 ? (es ? "Poca o ninguna espera" : "Little to no wait")
                          : (es ? `Unos ${minutes} min` : `About ${minutes} min`)}
                      </p>
                      <p className="mt-2 text-sm text-white">{es ? `${queue.queueCount} ${queue.queueCount === 1 ? "persona" : "personas"} en espera` : `${queue.queueCount} ${queue.queueCount === 1 ? "person" : "people"} waiting`}</p>
                      {updatedAt && minutes != null ? (
                        <p className="mt-1 text-xs text-white/75">{es ? "Última actualización" : "Last updated"} <time dateTime={wait?.generatedAt}>{updatedAt} {es ? "hora del Este" : "ET"}</time></p>
                      ) : null}
                    </>
                  )}
                </div>
                <Link href={`/check-in?location=${location.id}`} className="premium-primary mt-auto" aria-label={es ? `Registrarse en ${location.name.es}` : `Check in at ${location.name.en}`}>
                  {tr("Start check-in →")}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {savedVisit?<section className="premium-card mt-5 flex flex-wrap items-center justify-between gap-4 p-5">
        <div><h2 className="font-semibold">{language==="es"?"Continuar tu visita":"Resume your visit"}</h2><p className="text-sm text-[#00274C]/70">{language==="es"?"Abre la visita guardada en esta pestaña.":"Reopen the visit saved in this tab."}</p></div>
        <Link href={"/patients/"+encodeURIComponent(savedVisit)} className="rounded-full bg-[#00274C] px-4 py-2 text-sm font-semibold text-white">{language==="es"?"Abrir visita":"Open visit"}</Link>
        <button type="button" onClick={()=>{try{sessionStorage.removeItem("maize-last-visit");}catch{}setSavedVisit(null);}} className="text-sm underline">{language==="es"?"Olvidar":"Forget visit"}</button>
      </section>:null}
      <section className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4" aria-label={tr("How it works")}>
        {[["01", "Check in"], ["02", "Track your visit"], ["03", "Review summary"]].map(([number, label]) => (
          <div key={number} className="premium-card flex items-center gap-4 p-4 sm:block sm:p-6 sm:text-center">
            <p className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FFCB05] text-xs font-bold text-[#00274C] sm:mx-auto">{number}</p>
            <p className="text-sm font-semibold text-[#00274C] sm:mt-3">{tr(label)}</p>
          </div>
        ))}
      </section>

      <details className="premium-card mt-8 p-5">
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

