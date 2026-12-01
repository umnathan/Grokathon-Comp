"use client";

import {useEffect,useState} from "react";
import type {ReactNode} from "react";

export function PatientTheme({children}:{children:ReactNode}){
  const [dark,setDark]=useState(false);
  useEffect(()=>{try{setDark(localStorage.getItem("maize-theme")==="dark");}catch{}},[]);
  useEffect(()=>{
    function sync(){try{setDark(localStorage.getItem("maize-theme")==="dark");}catch{}}
    window.addEventListener("storage",sync);
    return()=>window.removeEventListener("storage",sync);
  },[]);
  return <div className="patient-theme min-h-screen" data-theme={dark?"dark":"light"}>
    <div className="mx-auto flex max-w-6xl justify-end px-5 pt-4 sm:px-8 print:hidden">
      <button type="button" aria-label="Dark mode / Modo oscuro" aria-pressed={dark} onClick={()=>{const next=!dark;setDark(next);try{localStorage.setItem("maize-theme",next?"dark":"light");}catch{}}} className="cursor-pointer rounded-full border border-[#00274C]/20 bg-white px-4 py-2 text-xs font-semibold transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2">
        {dark?"☀ Light / Claro":"☾ Dark / Oscuro"}
      </button>
    </div>
    {children}
  </div>;
}
