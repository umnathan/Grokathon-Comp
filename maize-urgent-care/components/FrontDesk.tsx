"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { clinicHourLabel, clinicHoursStatus, MAIZE_LOCATIONS, type LocationWait } from "@/lib/locations";
import { LanguageSwitch, usePatientLanguage } from "./PatientLanguage";

type Wait = { generatedAt: string; locations: (LocationWait & { walkInWaitMin: number | null })[] };
type VisitLink = { id: string; name: string; status: string };

const afterCheckIn = [
  {
    en: { title: "Keep your check-in code", detail: "Your visit page shows the code you can give staff when they ask." },
    es: { title: "Guarda tu código de registro", detail: "El código aparece en la página de tu visita. Muéstraselo al personal cuando te lo pida." },
  },
  {
    en: { title: "Watch for your room", detail: "Keep your visit page open. It will tell you when it’s your turn and where to go." },
    es: { title: "Consulta la sala asignada", detail: "Mantén abierta la página de tu visita. Ahí verás cuándo es tu turno y adónde ir." },
  },
  {
    en: { title: "Find your visit summary", detail: "Return to your visit page after staff publish your summary. You can read or download it there." },
    es: { title: "Consulta el resumen de tu visita", detail: "Vuelve a la página de tu visita cuando el personal publique el resumen. Podrás leerlo o descargarlo allí." },
  },
];

export function FrontDesk() {
  const { language, chooseLanguage, tr } = usePatientLanguage();
  const [savedVisit,setSavedVisit]=useState<string|null>(null);
  useEffect(()=>{try{setSavedVisit(sessionStorage.getItem("maize-last-visit"));}catch{}},[]);
  const [wait, setWait] = useState<Wait | null>(null);
  const [waitUnavailable, setWaitUnavailable] = useState(false);
  const [clinicTime, setClinicTime] = useState<Date | null>(null);
  const [visits, setVisits] = useState<VisitLink[]>([]);
  const demoVisits = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setClinicTime(new Date());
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
    <main lang={language} className="maize-home mx-auto w-full max-w-6xl px-5 py-5 sm:px-8 sm:py-7">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="maize-home-muted text-xs font-semibold">{es ? "Demostración con clínicas ficticias" : "Fictional clinic demo"}</p>
        <LanguageSwitch language={language} onChange={chooseLanguage} />
      </div>
      <div className="maize-home-grid">
        <section className="maize-home-intro flex flex-col gap-2 md:flex-row md:items-end md:justify-between md:gap-5" aria-labelledby="maize-home-title">
          <div>
            <h1 id="maize-home-title" className="maize-home-title font-serif">
              {es ? "Atención urgente, más cerca de casa." : "Urgent care, closer to home."}
            </h1>
            <p className="maize-home-muted mt-2 max-w-2xl text-sm leading-relaxed sm:text-base">
              {es ? "Compara las esperas, regístrate desde tu teléfono y sigue tu visita en tiempo real." : "Compare clinic waits, check in from your phone, and follow your visit in real time."}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 md:flex-col md:items-end">
            <Link className="maize-home-track inline-flex min-h-10 items-center gap-2 text-sm font-semibold" href={savedVisit ? `/patients/${encodeURIComponent(savedVisit)}` : "#maize-demo-visits"}
              onClick={() => { if (!savedVisit && demoVisits.current) demoVisits.current.open = true; }}>
              {savedVisit ? (es ? "Continuar tu visita" : "Resume your visit") : (es ? "Ver visitas de demostración" : "Find a demo visit")}
              <span aria-hidden="true">{savedVisit ? "→" : "↓"}</span>
            </Link>
            {savedVisit ? (
              <button type="button" onClick={() => {
                try { sessionStorage.removeItem("maize-last-visit"); } catch {}
                setSavedVisit(null);
              }} className="maize-home-muted min-h-10 text-xs underline underline-offset-4">
                {es ? "Olvidar visita guardada" : "Forget saved visit"}
              </button>
            ) : null}
          </div>
        </section>
        <section className="maize-home-clinics" aria-labelledby="maize-locations">
          <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
            <h2 id="maize-locations" className="font-serif text-2xl leading-tight sm:text-[1.75rem]">{es ? "Elige una clínica" : "Choose a clinic"}</h2>
            {updatedAt ? (
              <p className="maize-home-muted text-xs">
                {es ? "Última actualización" : "Last updated"} <time dateTime={wait?.generatedAt}>{updatedAt} {es ? "hora del Este" : "ET"}</time>
              </p>
            ) : null}
          </div>
          <p className="maize-home-muted mt-1 text-sm">
            {es ? "Espera estimada para una nueva llegada. Puede variar según la urgencia y la disponibilidad del personal." : "Estimated waits for new arrivals. Your wait may vary by urgency and staff availability."}
          </p>
          {waitUnavailable ? <p role="status" className="mt-2 text-sm">{es ? "No se pudo actualizar la fila. Los datos visibles corresponden a la última actualización." : "The queue couldn’t refresh. Any figures shown are from the last update."}</p> : null}
          <ul className="mt-3 grid gap-3 md:grid-cols-3">
            {MAIZE_LOCATIONS.map((location) => {
              const queue = wait?.locations.find((entry) => entry.locationId === location.id);
              const minutes = queue?.walkInWaitMin;
              const schedule = clinicTime ? clinicHoursStatus(location, clinicTime) : null;
              const nextHour = schedule ? clinicHourLabel(schedule.nextHour, language) : "";
              const closed = schedule?.open === false;
              const hoursLabel = schedule?.open
                ? (es ? `Abierta hasta las ${nextHour} ET` : `Open until ${nextHour} ET`)
                : (es ? `Cerrada · abre ${schedule?.tomorrow ? "mañana " : ""}a las ${nextHour} ET`
                  : `Closed · opens ${schedule?.tomorrow ? "tomorrow " : ""}at ${nextHour} ET`);
              return (
                <li key={location.id} className="maize-home-location flex min-w-0 flex-col p-4">
                  <h3 className="text-base font-bold">{location.name[language]}</h3>
                  <div className="mt-1 space-y-1 text-xs">
                    <p className="maize-home-muted">{es ? "Horario diario" : "Daily hours"} · {location.hours[language]}</p>
                    {schedule ? <p className={`font-semibold ${schedule.open ? "text-emerald-800" : "text-amber-900"}`}>{hoursLabel}</p> : null}
                  </div>
                  <div className="maize-home-estimate my-3 min-h-[3.5rem] pt-3">
                    {!queue ? (
                      waitUnavailable ? <p className="text-sm">{es ? "Fila no disponible" : "Queue unavailable"}</p> : <p className="premium-skeleton h-5 w-3/4"><span className="sr-only">{tr("Checking the board…")}</span></p>
                    ) : (
                      <>
                        <p className="maize-home-wait font-semibold">
                          {closed && minutes != null ? <span className="maize-home-muted text-xs">{es ? "Estimación de demostración" : "Demo estimate"} · </span> : null}
                          {minutes == null ? (es ? "Estimación no disponible" : "Estimate unavailable")
                            : minutes <= 5 ? (es ? "Poca o ninguna espera" : "Little to no wait")
                            : (es ? `Unos ${minutes} min` : `About ${minutes} min`)}
                        </p>
                        <p className="maize-home-muted mt-1 text-xs">{es ? `${queue.queueCount} ${queue.queueCount === 1 ? "persona" : "personas"} en espera` : `${queue.queueCount} ${queue.queueCount === 1 ? "person" : "people"} waiting`}</p>
                      </>
                    )}
                  </div>
                  <Link href={`/check-in?location=${location.id}`} className="maize-home-check-in mt-auto" aria-label={es ? `${closed ? "Registro demo" : "Registrarme"} en ${location.name.es}` : `${closed ? "Demo check-in" : "Check in"} at ${location.name.en}`}>
                    {closed ? (es ? "Registro demo" : "Demo check-in") : (es ? "Registrarme" : "Check in")} <span aria-hidden="true">→</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <section className="mt-5" aria-labelledby="maize-after-check-in">
        <h2 id="maize-after-check-in" className="font-serif text-2xl leading-tight">
          {es ? "¿Qué pasa después de registrarte?" : "What happens after check-in?"}
        </h2>
        <ol className="mt-3 grid gap-3 md:grid-cols-3">
          {afterCheckIn.map((step) => (
            <li key={step.en.title} className="rounded-xl border border-[#00274C]/15 border-t-2 border-t-[#FFCB05] bg-white px-4 py-3">
              <h3 className="text-sm font-bold">{step[language].title}</h3>
              <p className="maize-home-muted mt-1 text-sm leading-relaxed">{step[language].detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <details id="maize-demo-visits" ref={demoVisits} className="premium-card mt-5 scroll-mt-4 p-4">
        <summary className="cursor-pointer text-sm font-semibold">{language==="es"?"Visitas de demostración":"Demo visit directory"}</summary>
        <p className="mb-2 mt-3 text-xs font-semibold text-[#00274C]/70">{tr("Hackathon demo · Synthetic data only")}</p>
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

