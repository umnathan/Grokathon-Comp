"use client";
import {useState} from "react";

export function PatientActions({id,code,status,language,onChanged,feedbackSubmitted}:{id:string;code:string;status:string;language:"en"|"es";onChanged:()=>void;feedbackSubmitted:boolean}){
 const es=language==="es";
 const [open,setOpen]=useState<"worsening"|"cancel"|null>(null);
 const [note,setNote]=useState("");
 const [pending,setPending]=useState(false);
 const [message,setMessage]=useState("");
 const [failed,setFailed]=useState(false);
 const [ratings,setRatings]=useState([0,0,0]);
 const [sent,setSent]=useState(false);
 const active=["checked_in","triaging","waiting","escalated"].includes(status);
 const button="cursor-pointer rounded-xl border border-[#00274C]/20 px-4 py-3 text-sm font-semibold transition hover:bg-slate-100 active:scale-[.97] disabled:opacity-50 disabled:cursor-not-allowed";
 async function send(action:string,extra:Record<string,unknown>={}){
   setPending(true);setMessage("");setFailed(false);
   try{
     const response=await fetch("/api/patients/"+id+"/actions",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code,action,...extra})});
     if(!response.ok)throw Error();
     if(action==="feedback")setSent(true);
     setOpen(null);setNote("");
     setMessage(action==="worsening"?(es?"Aviso registrado. Informa al personal directamente si necesitas ayuda.":"Report recorded. Tell staff directly if you need help."):action==="cancel"?(es?"Registro cancelado.":"Check-in cancelled."):(es?"Gracias por tus comentarios.":"Thank you for your feedback."));
     onChanged();
   }catch{setFailed(true);setMessage(es?"No se pudo completar la solicitud. Habla directamente con el personal.":"Request could not be completed. Please speak directly with staff.");}
   finally{setPending(false);}
 }
 if(!active&&status!=="completed"&&!message)return null;
 return <section className="premium-card mt-6 p-5 sm:p-7 print:hidden">
   {active?<><h2 className="font-serif text-2xl">{es?"¿Necesitas ayuda?":"Need help while waiting?"}</h2>
   <p className="mt-2 text-sm">{es?"Si tus síntomas empeoran, avisa directamente al personal. En una emergencia, llama al 911.":"If symptoms worsen, tell clinic staff directly. In an emergency, call 911."}</p>
   <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={pending} onClick={()=>setOpen("worsening")} className={button+" border-amber-600 text-amber-900"}>{es?"Mis síntomas empeoraron":"My symptoms have worsened"}</button>
   {status!=="escalated"?<button type="button" disabled={pending} onClick={()=>setOpen("cancel")} className={button}>{es?"Cancelar registro":"Cancel check-in"}</button>:null}</div>
   {open==="worsening"?<div className="mt-4 rounded-xl bg-amber-50 p-4"><label className="block text-sm font-semibold">{es?"¿Qué cambió? (opcional)":"What changed? (optional)"}<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)} rows={3} className="mt-2 w-full rounded-xl border border-amber-200 bg-white p-3 font-normal"/></label><p className="mt-2 text-xs">{es?"No esperes una respuesta de esta aplicación para pedir ayuda.":"Do not wait for an app response to seek help."}</p><button disabled={pending} type="button" onClick={()=>void send("worsening",{note})} className={button+" mt-3 bg-white"}>{es?"Enviar aviso":"Send report"}</button> <button type="button" disabled={pending} onClick={()=>setOpen(null)} className={button}>{es?"Volver":"Back"}</button></div>:null}
   {open==="cancel"?<div className="mt-4 rounded-xl bg-slate-100 p-4"><p className="text-sm">{es?"¿Cancelar tu registro? Perderás tu lugar en la fila. Si necesitas atención, habla con el personal antes de salir.":"Cancel your check-in? You will lose your queue position. If you need care, speak with staff before leaving."}</p><button type="button" disabled={pending} onClick={()=>void send("cancel")} className={button+" mt-3 bg-white"}>{es?"Confirmar cancelación":"Confirm cancellation"}</button> <button type="button" disabled={pending} onClick={()=>setOpen(null)} className={button}>{es?"Seguir esperando":"Keep waiting"}</button></div>:null}</>:null}
   {status==="completed"?<><h2 className="font-serif text-2xl">{es?"Tu opinión importa":"How was your visit?"}</h2>{sent||feedbackSubmitted?<p className="mt-3 text-sm text-emerald-800">{es?"Gracias por compartir tu opinión.":"Thanks for sharing your feedback."}</p>:<><p className="mt-2 text-sm">{es?"Califica tu experiencia de 1 a 5.":"Rate your experience from 1 to 5."}</p>{(es?["Experiencia general","Tiempo de espera","Comunicación"]:["Overall experience","Waiting time","Communication"]).map((label,i)=><fieldset key={i} className="mt-4"><legend className="text-sm font-semibold">{label}</legend><div className="mt-2 flex gap-2">{[1,2,3,4,5].map(n=><button key={n} type="button" aria-pressed={ratings[i]===n} aria-label={label+" "+n+" / 5"} onClick={()=>setRatings(old=>old.map((v,j)=>j===i?n:v))} className={button+" min-w-10 "+(ratings[i]===n?"bg-[#FFCB05]":"")}>{n}</button>)}</div></fieldset>)}<button type="button" disabled={pending||ratings.includes(0)} onClick={()=>void send("feedback",{overall:ratings[0],wait:ratings[1],communication:ratings[2]})} className={button+" mt-5 bg-[#00274C] text-white hover:text-[#00274C]"}>{es?"Enviar opinión":"Submit feedback"}</button></>}</>:null}
   {pending?<p role="status" className="mt-3 text-sm">{es?"Enviando…":"Sending…"}</p>:null}
   {message?<p role="status" className={"premium-toast mt-4 border-l-4 text-sm font-medium "+(failed?"border-l-red-700 text-red-800":"border-l-emerald-600 text-emerald-800")}>{message}</p>:null}
 </section>;
}

