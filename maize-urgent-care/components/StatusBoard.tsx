"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PatientActions } from "./PatientActions";
import { PatientMessages, type PatientThreadMessage } from "./PatientMessages";
import { findMaizeLocation } from "@/lib/locations";

type TimelineStep={status:string;label:string;state:"done"|"current"|"upcoming"};
type StatusPayload={
  id:string;locationId:string;name:string;status:string;feedbackSubmitted:boolean;checkInCode:string;arrivedAt:string;summaryApprovedAt:string|null;
  esiLabel:string|null;statusPageText:string|null;waitEstimateMin:number|null;queuePosition:number|null;roomName:string|null;
  avs:string|null;dischargeInstructions:string|null;followUpBookedAt:string|null;disclaimer:string;reviewing:boolean;timeline:TimelineStep[];
  messages?:PatientThreadMessage[];awaitingReply?:boolean;canMessage?:boolean;liveEtaMin?:number|null;
};
const translations={
  en:{visit:"Your visit",home:"Home",missing:"We can’t find that visit.",loading:"Opening your visit…",live:"Live visit updates",offline:"Connection interrupted · showing last update",confirmed:"Check-in confirmed",code:"Your check-in code",show:"Show this code to the doctor with your ID.",copy:"Copy code",copied:"Copied",copyFailed:"Select and copy the code above.",arrived:"Checked in",now:"Right now",next:"You are next in line.",position:"Your queue position",wait:"Estimated wait",minutes:"min",room:"Your room",go:"Please go to",timeline:"Your care journey",done:"Complete",current:"Current step",upcoming:"Coming up",summary:"After-visit summary",instructions:"Discharge instructions",approved:"Approved by staff",pending:"Your summary will appear here after staff review and approval.",print:"Print / save as PDF",download:"Download text",follow:"Follow-up appointment",original:"Clinical notes are shown in their original language.",demo:"Demo only. Do not enter real patient information.",emergency:"This is not a diagnosis. In an emergency, call 911.",reviewing:"Grok is reviewing your symptoms"},
  es:{visit:"Tu visita",home:"Inicio",missing:"No encontramos esa visita.",loading:"Cargando tu visita…",live:"Actualizaciones en tiempo real",offline:"Conexión interrumpida · mostrando la última actualización",confirmed:"Registro confirmado",code:"Tu código de registro",show:"Muestra este código al médico junto con tu identificación.",copy:"Copiar código",copied:"Copiado",copyFailed:"Selecciona y copia el código de arriba.",arrived:"Fecha de registro",now:"Ahora",next:"Eres la siguiente persona en la fila.",position:"Tu posición en la fila",wait:"Espera estimada",minutes:"min",room:"Tu sala",go:"Por favor, dirígete a",timeline:"Tu recorrido de atención",done:"Completado",current:"Paso actual",upcoming:"Próximamente",summary:"Resumen de la visita",instructions:"Indicaciones de alta",approved:"Aprobado por el personal",pending:"Tu resumen aparecerá aquí después de la revisión y aprobación del personal.",print:"Imprimir / guardar como PDF",download:"Descargar texto",follow:"Cita de seguimiento",original:"Las notas clínicas se muestran en su idioma original.",demo:"Solo demostración. No ingreses datos reales de pacientes.",emergency:"Esto no es un diagnóstico. En una emergencia, llama al 911.",reviewing:"Grok está revisando tus síntomas"}
};
const spanish:Record<string,string>={checked_in:"Registro completado",triaging:"Revisión de síntomas",waiting:"En espera",escalated:"Requiere atención pronta",called:"Llamado a consulta",in_progress:"Con un profesional",completed:"Visita finalizada",left:"Se retiró"};
const english:Record<string,string>={checked_in:"Checked in",triaging:"Reviewing symptoms",waiting:"Waiting for your turn",escalated:"Needs prompt review",called:"Called to your room",in_progress:"With a clinician",completed:"Visit finished",left:"Left the clinic"};

const nextActions: Record<string, { en: string; es: string }> = {
  checked_in: { en: "Keep your check-in code handy while staff review your visit.", es: "Ten a mano tu código de registro mientras el personal revisa tu visita." },
  triaging: { en: "Wait for the clinic to finish reviewing your check-in.", es: "Espera a que la clínica termine de revisar tu registro." },
  waiting: { en: "Keep an eye on this page for your room assignment.", es: "Consulta esta página para ver qué sala te asignan." },
  escalated: { en: "Speak directly with clinic staff.", es: "Habla directamente con el personal de la clínica." },
  called: { en: "Ask clinic staff for directions to your room.", es: "Pregunta al personal de la clínica cómo llegar a tu sala." },
  in_progress: { en: "Follow the instructions from your care team.", es: "Sigue las indicaciones de tu equipo de atención." },
  completed: { en: "Check below for your after-visit summary.", es: "Consulta abajo el resumen de tu visita." },
  left: { en: "Contact the clinic if you have questions about this visit.", es: "Comunícate con la clínica si tienes preguntas sobre esta visita." },
};

export function StatusBoard({patientId,initial}:{patientId:string;initial:StatusPayload|null}){
  const [status,setStatus]=useState(initial);
  const [missing,setMissing]=useState(initial==null);
  const [language,setLanguage]=useState<"en"|"es">("en");
  const [offline,setOffline]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const [roomNotice,setRoomNotice]=useState(true);
  const [waitHistory,setWaitHistory]=useState<{minutes:number;at:number}[]>([]);
  const [copyState,setCopyState]=useState<"idle"|"copied"|"failed">("idle");
  const [saveState, setSaveState] = useState<"idle" | "saved" | "failed">("idle");
  const [estimateCheckedAt, setEstimateCheckedAt] = useState<string | null>(null);
  const t=translations[language],labels=language==="es"?spanish:english;
  const location = findMaizeLocation(status?.locationId);
  useEffect(()=>{try{if(localStorage.getItem("maize-language")==="es")setLanguage("es");}catch{}},[]);
  useEffect(() => {
    try {
      setSaveState(sessionStorage.getItem("maize-last-visit") === patientId ? "saved" : "idle");
    } catch {
      setSaveState("idle");
    }
  }, [patientId]);
  useEffect(()=>{
    let cancelled=false;
    async function load(){
      try{
        const res=await fetch("/api/patients/"+patientId,{cache:"no-store"});
        if(cancelled)return;
        if(res.status===404){setMissing(true);return;}
        if(!res.ok){setOffline(true);return;}
        const body=await res.json() as StatusPayload;
        if(!cancelled){
          setStatus(body);
          setMissing(false);
          setOffline(false);
          setEstimateCheckedAt(body.queuePosition !== null && body.waitEstimateMin !== null ? new Date().toISOString() : null);
        }
      }catch{if(!cancelled)setOffline(true);}
    }
    void load();const timer=window.setInterval(()=>void load(),3000);
    return()=>{cancelled=true;window.clearInterval(timer);};
  },[patientId,refresh]);
  useEffect(()=>{if(status?.waitEstimateMin!=null&&status.queuePosition!=null){const minutes=status.waitEstimateMin;setWaitHistory(old=>old.at(-1)?.minutes===minutes?old:[...old.slice(-5),{minutes,at:Date.now()}]);}},[status?.waitEstimateMin,status?.queuePosition]);
  useEffect(()=>{setRoomNotice(true);},[status?.roomName,status?.status]);

  // "It's your turn" alert: vibrate, chime, notify, and flash the tab when the patient is called.
  const [alertsOn,setAlertsOn]=useState(false);
  const audioRef=useRef<AudioContext|null>(null);
  const prevStatus=useRef<string|null>(null);
  useEffect(()=>{try{setAlertsOn(localStorage.getItem("maize-turn-alerts")==="1");}catch{}},[]);
  async function enableAlerts(){
    try{
      const Ctx=window.AudioContext??(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if(Ctx&&!audioRef.current)audioRef.current=new Ctx();
      void audioRef.current?.resume();
      if("Notification" in window&&Notification.permission==="default")await Notification.requestPermission();
      navigator.vibrate?.(120);
      setAlertsOn(true);
      try{localStorage.setItem("maize-turn-alerts","1");}catch{}
    }catch{setAlertsOn(true);}
  }
  useEffect(()=>{
    const now=status?.status??null;
    const before=prevStatus.current;
    prevStatus.current=now;
    if(!now||before===null||before===now||now!=="called")return;
    const room=status?.roomName;
    const es=language==="es";
    const title=es?"¡Es tu turno!":"It’s your turn!";
    const body=room?(es?`Por favor, dirígete a ${room}.`:`Please go to ${room}.`):(es?"El personal te está llamando.":"Staff are calling you now.");
    try{navigator.vibrate?.([300,150,300,150,600]);}catch{}
    try{
      const ctx=audioRef.current;
      if(ctx){[660,880,990].forEach((f,i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=f;g.gain.setValueAtTime(0.0001,ctx.currentTime+i*0.22);g.gain.exponentialRampToValueAtTime(0.3,ctx.currentTime+i*0.22+0.03);g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+i*0.22+0.3);o.connect(g).connect(ctx.destination);o.start(ctx.currentTime+i*0.22);o.stop(ctx.currentTime+i*0.22+0.35);});}
    }catch{}
    try{if("Notification" in window&&Notification.permission==="granted")new Notification(title,{body,icon:"/icon.svg",tag:"maize-turn"});}catch{}
    const base=document.title;let on=false;
    const flash=window.setInterval(()=>{on=!on;document.title=on?`🔔 ${title}`:base;},900);
    const stop=window.setTimeout(()=>{window.clearInterval(flash);document.title=base;},20000);
    return()=>{window.clearInterval(flash);window.clearTimeout(stop);document.title=base;};
  },[status?.status,status?.roomName,language]);
  function chooseLanguage(value:"en"|"es"){
    setLanguage(value);try{localStorage.setItem("maize-language",value);}catch{}
  }
  const date=(value:string)=>new Date(value).toLocaleString(language==="es"?"es-US":"en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Detroit"})+" ET";
  const nextAction = status?.status === "called" && status.roomName
    ? t.go + " " + status.roomName + "."
    : status && nextActions[status.status]?.[language];
  const saveLabel = language === "es" ? "Guardar visita en esta pestaña" : "Save visit in this tab";
  const saveMessage = saveState === "saved"
    ? (language === "es" ? "Guardado. Vuelve a abrir la visita desde el inicio en esta pestaña." : "Saved. Reopen from the homepage in this tab.")
    : saveState === "failed"
      ? (language === "es" ? "No se pudo guardar el acceso directo." : "The shortcut couldn’t be saved.")
      : "";
  function saveVisit() {
    try {
      sessionStorage.setItem("maize-last-visit", patientId);
      setSaveState("saved");
    } catch {
      setSaveState("failed");
    }
  }
  async function copyCode(){
    if(!status)return;
    try{await navigator.clipboard.writeText(status.checkInCode);setCopyState("copied");}catch{setCopyState("failed");}
  }
  function downloadSummary(){
    if(!status?.avs)return;
    const text=["MAIZE URGENT CARE",t.summary,status.name,status.checkInCode,t.approved+(status.summaryApprovedAt?" · "+date(status.summaryApprovedAt):""),"",status.avs,"",t.instructions,status.dischargeInstructions??"",status.followUpBookedAt?t.follow+": "+date(status.followUpBookedAt):"",t.demo].join("\n");
    const url=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));
    const link=document.createElement("a");link.href=url;link.download="maize-after-visit-summary.txt";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const action="cursor-pointer rounded-xl border border-[#00274C]/20 px-4 py-2.5 text-sm font-semibold transition active:scale-95 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none";
  return <main lang={language} className="mx-auto min-h-screen w-full max-w-6xl px-5 py-8 text-[#00274C] sm:px-8 lg:px-10 lg:py-12">
    <header className="flex flex-wrap items-center justify-between gap-3 print:hidden">
      <Link href="/" className="text-sm font-semibold tracking-wider">MAIZE · {t.home}</Link>
      <div className="flex gap-1 rounded-full bg-white p-1 border border-[#00274C]/15" aria-label="Language / Idioma">
        {(["en","es"] as const).map(value=><button key={value} type="button" aria-pressed={language===value} onClick={()=>chooseLanguage(value)} className={"cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold "+(language===value?"bg-[#00274C] text-white":"hover:bg-slate-100")}>{value==="en"?"English":"Español"}</button>)}
      </div>
    </header>
    {missing?<section className="premium-card mt-8 p-8 text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#FFCB05] text-2xl" aria-hidden="true">?</div><h1 className="mt-5 font-serif text-3xl">{t.missing}</h1><Link href="/" className="premium-primary mt-6">{t.home}</Link></section>:!status?<section className="mt-8" aria-label={t.loading}><div className="premium-skeleton h-10 w-2/3"/><div className="mt-6 grid gap-5 lg:grid-cols-2"><div className="premium-skeleton h-60"/><div className="premium-skeleton h-60"/></div></section>:<>
      <div className="mt-7 flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div><p className="text-xs font-semibold uppercase tracking-widest">{t.visit}{location ? " · " + location.name[language] : ""}</p><h1 className="mt-2 font-serif text-4xl sm:text-5xl">{status.name}</h1></div>
        <p className="flex items-center gap-2 text-xs font-medium" role="status"><span className={"h-2.5 w-2.5 rounded-full "+(offline?"bg-amber-500":"bg-emerald-600")}/>{offline?t.offline:t.live}</p>
      </div>
      {status.status==="called"&&status.roomName&&roomNotice?<aside role="alert" className="premium-stage mt-6 rounded-3xl border-2 border-[#00274C] bg-[#FFCB05] p-6 shadow-lg print:hidden"><div className="flex justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest">{language==="es"?"Es tu turno":"It’s your turn"}</p><h2 className="mt-2 text-3xl font-bold">{t.go} {status.roomName}</h2><p className="mt-2 text-sm">{language==="es"?"Muestra tu código al médico junto con tu identificación.":"Show your check-in code to the doctor with your ID."}</p></div><button className="self-start rounded-full border border-[#00274C]/30 px-3 py-2 text-sm font-semibold" onClick={()=>setRoomNotice(false)}>{language==="es"?"Entendido":"Got it"}</button></div></aside>:null}
      {nextAction && !(status.status === "called" && status.roomName && roomNotice) ? <section className="premium-card mt-6 px-5 py-4 print:hidden" aria-live="polite">
        <h2 className="text-xs font-bold uppercase tracking-wider">{language === "es" ? "Qué hacer ahora" : "What to do now"}</h2>
        <p className="mt-1 font-semibold">{nextAction}</p>
      </section> : null}
      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_1.35fr] print:hidden">
        <section className="premium-pass p-5 sm:p-7">
          <p className="text-sm font-semibold text-emerald-700">✓ {t.confirmed}</p>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wider">{t.code}</p>
          <p className="mt-1 select-all break-all font-mono text-3xl font-bold tracking-wider">{status.checkInCode}</p>
          <p className="mt-2 text-sm">{t.show}</p>
          <p className="mt-4 text-xs text-[#00274C]/70">{t.arrived}: {date(status.arrivedAt)}</p>
          <div className="premium-pass-cut mt-5 pt-4">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2">
              <button type="button" onClick={() => void copyCode()} className={action + " min-h-11"}>
                {copyState === "copied" ? t.copied : t.copy}
              </button>
              <button
                type="button"
                className={action + " min-h-11"}
                onClick={saveVisit}
              >
                {saveState === "saved" ? (language === "es" ? "✓ Guardado" : "✓ Saved") : saveLabel}
              </button>
            </div>
            <p aria-live="polite" className="mt-2 text-xs empty:mt-0">{copyState === "failed" ? t.copyFailed : ""}</p>
            <p role="status" className="mt-2 text-xs empty:mt-0">{saveMessage}</p>
          </div>
        </section>
        <section aria-live="polite" className="premium-navy p-6 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#FFCB05]">{t.now}</p>
          <h2 className="mt-3 font-serif text-3xl">{status.reviewing?t.reviewing:labels[status.status]??status.status}</h2>
          {status.queuePosition!==null?<div className="mt-5 grid grid-cols-2 gap-4">
            <div><p className="text-xs text-white/80">{t.position}</p><p className="text-4xl font-bold text-[#FFCB05]">#{status.queuePosition}</p></div>
            {(status.liveEtaMin??status.waitEstimateMin)!=null?<div><p className="text-xs text-white/80">{t.wait}</p><p className="text-4xl font-bold text-[#FFCB05]">~{status.liveEtaMin??status.waitEstimateMin} <span className="text-lg">{t.minutes}</span></p>{status.liveEtaMin!=null?<p className="mt-1 text-[11px] text-white/75">{language==="es"?"Estimación en vivo del plan de flujo de la clínica":"Live estimate from the clinic’s flow plan"}</p>:null}</div>:null}
          </div>:null}
          {status.queuePosition!=null&&waitHistory.length>1?<div className="mt-5 border-t border-white/20 pt-3"><p className="text-xs font-semibold">{language==="es"?"Cambios en la espera":"Wait estimate changes"}</p><div className="mt-2 flex items-end gap-3">{waitHistory.map((item,i)=><div key={item.at+"-"+i} className="flex flex-1 flex-col items-center gap-1"><span className="text-xs">{item.minutes}m</span><div className="w-full max-w-12 rounded-t bg-[#FFCB05]" style={{height:Math.max(4,40*item.minutes/Math.max(1,...waitHistory.map(v=>v.minutes)))}}/></div>)}</div><p className="mt-2 text-xs text-white/75">{language==="es"?"Las estimaciones pueden cambiar según las necesidades clínicas.":"Estimates may change based on clinical needs."}</p></div>:null}
          {["checked_in","triaging","waiting","escalated"].includes(status.status) ? (
            <div className="mt-4 rounded-xl bg-white/10 p-3">
              {alertsOn ? (
                <p className="text-sm">🔔 {language==="es"?"Te avisaremos en este teléfono cuando sea tu turno. Mantén esta página abierta.":"We’ll alert this phone when it’s your turn. Keep this page open."}</p>
              ) : (
                <button type="button" onClick={()=>void enableAlerts()} className="cursor-pointer rounded-full bg-[#FFCB05] px-4 py-2 text-sm font-semibold text-[#00274C] transition active:scale-95">
                  🔔 {language==="es"?"Avísame cuando sea mi turno":"Notify me when it’s my turn"}
                </button>
              )}
            </div>
          ) : null}
          {status.queuePosition === 1 ? <p className="mt-3 text-sm">{language === "es" ? "Estás al frente de la fila de esta clínica. El personal te avisará cuando sea tu turno." : "You’re first in this location’s queue. Staff will let you know when it’s your turn."}</p> : null}
          {status.roomName&&(status.status==="called"||status.status==="in_progress")?<div className="mt-5 rounded-xl bg-[#FFCB05] p-4 text-[#00274C]"><p className="text-xs font-semibold">{status.status==="called"?t.go:t.room}</p><p className="text-3xl font-bold">{status.roomName}</p></div>:null}
          {status.statusPageText?<div className="mt-4 border-t border-white/20 pt-3 text-sm leading-relaxed">{language==="es"?<p className="mb-1 text-xs text-white/75">{t.original}</p>:null}<p>{status.statusPageText}</p></div>:null}
          {estimateCheckedAt && status.queuePosition !== null && status.waitEstimateMin !== null ? (
            <p className="mt-4 text-xs text-white/80" aria-live="off">
              {language === "es" ? "Última consulta de la estimación: " : "Estimate last checked: "}
              <time dateTime={estimateCheckedAt}>{date(estimateCheckedAt)}</time>
            </p>
          ) : null}
        </section>
      </div>
      <section className="premium-card mt-6 p-6 sm:p-8 print:hidden">
        <h2 className="font-serif text-2xl">{t.timeline}</h2>
        <ol className="mt-6">
          {status.timeline.map((item,i)=><li key={item.status} aria-current={item.state==="current"?"step":undefined} className="relative flex min-h-20 gap-4 pb-5 last:min-h-0 last:pb-0">
            {i<status.timeline.length-1?<span aria-hidden="true" className={"absolute left-[19px] top-9 h-[calc(100%-24px)] w-0.5 "+(item.state==="done"?"bg-[#00274C]":"bg-slate-200")}/>:null}
            <span className={"relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 font-bold "+(item.state==="done"?"border-[#00274C] bg-[#00274C] text-white":item.state==="current"?"border-[#00274C] bg-[#FFCB05] ring-4 ring-[#FFCB05]/25":"border-slate-200 bg-white text-slate-500")}>{item.state==="done"?"✓":i+1}</span>
            <div className={"flex-1 rounded-xl px-4 py-2 "+(item.state==="current"?"bg-[#FFCB05]/15":"")}><p className="font-semibold">{labels[item.status]??item.label}</p><p className="text-xs text-[#00274C]/70">{t[item.state]}</p></div>
          </li>)}
        </ol>
      </section>
      {status.status==="completed"||status.avs?<section className="premium-card premium-document mt-6 p-6 sm:p-8 print:mt-0 print:border-0 print:p-0">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-serif text-2xl">{t.summary}</h2>{status.avs?<span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">{t.approved}</span>:null}</div>
        {status.avs?<>
          <p className="mt-2 text-sm text-[#00274C]/70">{status.name} · {status.checkInCode}{status.summaryApprovedAt?" · "+date(status.summaryApprovedAt):""}</p>
          {language==="es"?<p className="mt-3 text-xs font-medium">{t.original}</p>:null}
          <p className="mt-5 whitespace-pre-wrap break-words leading-relaxed">{status.avs}</p>
          {status.dischargeInstructions?<div className="mt-5 border-t border-[#00274C]/15 pt-5"><h3 className="font-semibold">{t.instructions}</h3><p className="mt-2 whitespace-pre-wrap break-words leading-relaxed">{status.dischargeInstructions}</p></div>:null}
          {status.followUpBookedAt?<div className="mt-5 border-t border-[#00274C]/15 pt-5"><h3 className="font-semibold">{t.follow}</h3><p className="mt-2">{date(status.followUpBookedAt)}</p></div>:null}
          <div className="mt-6 flex flex-wrap gap-3 print:hidden"><button type="button" className={action} onClick={()=>window.print()}>{t.print}</button><button type="button" className={action} onClick={downloadSummary}>{t.download}</button></div>
        </>:<p className="mt-3 text-sm">{t.pending}</p>}
      </section>:null}
      {status.followUpBookedAt&&!status.avs?<section className="mt-5 rounded-2xl bg-white p-5"><h2 className="font-semibold">{t.follow}</h2><p className="mt-2">{date(status.followUpBookedAt)}</p></section>:null}
      <PatientMessages patientId={patientId} code={status.checkInCode} language={language} messages={status.messages??[]} awaitingReply={Boolean(status.awaitingReply)} canMessage={status.canMessage!==false} onSent={()=>setRefresh(v=>v+1)}/>
      <PatientActions id={patientId} code={status.checkInCode} status={status.status} language={language} onChanged={()=>setRefresh(v=>v+1)} feedbackSubmitted={status.feedbackSubmitted}/>
      <footer className="mt-8 text-xs leading-relaxed text-[#00274C]/75">{t.demo} {t.emergency}</footer>
    </>}
  </main>;
}

