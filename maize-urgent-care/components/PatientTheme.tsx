"use client";

import {useEffect,useState} from "react";
import type {ReactNode} from "react";
import Link from "next/link";

export function PatientTheme({children}:{children:ReactNode}){
  const [dark,setDark]=useState(false);
  useEffect(()=>{try{setDark(localStorage.getItem("maize-theme")==="dark");}catch{}},[]);
  useEffect(()=>{
    function sync(){try{setDark(localStorage.getItem("maize-theme")==="dark");}catch{}}
    window.addEventListener("storage",sync);
    return()=>window.removeEventListener("storage",sync);
  },[]);
  return <div className="patient-theme premium-patient min-h-screen" data-theme={dark?"dark":"light"}>
    <header className="premium-shell print:hidden">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4 sm:px-8">
        <Link href="/" aria-label="Maize Urgent Care home / Inicio" className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#00274C] text-[#FFCB05] shadow-sm">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="none" aria-hidden="true"><path d="M12 3v18M3 12h18" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1" opacity=".35"/></svg>
          </span>
          <span><span className="block text-sm font-bold tracking-[.18em]">MAIZE</span><span className="block text-[10px] font-medium tracking-[.18em] opacity-70">URGENT CARE</span></span>
        </Link>
        <button type="button" aria-label="Dark mode / Modo oscuro" aria-pressed={dark} onClick={()=>{const next=!dark;setDark(next);try{localStorage.setItem("maize-theme",next?"dark":"light");}catch{}}} className="premium-theme-button flex items-center gap-2 rounded-full border border-[#00274C]/15 bg-white px-4 py-2.5 text-xs font-semibold">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">{dark?<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>:<path d="M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15Z"/>}</svg>
          {dark?"Light / Claro":"Dark / Oscuro"}
        </button>
      </div>
    </header>
    {children}
  </div>;
}
