"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

const KEY = "maize-staff-name";
const DEFAULT_NAME = "Front desk (synthetic)";

const IdentityContext = createContext<{ name: string; setName: (name: string) => void } | null>(null);

export function StaffIdentityProvider({ children }: { children: ReactNode }) {
  const [name, setNameState] = useState(DEFAULT_NAME);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved?.trim()) setNameState(saved);
    } catch {}
  }, []);
  function setName(next: string) {
    const clean = next.trim().slice(0, 60) || DEFAULT_NAME;
    setNameState(clean);
    try { localStorage.setItem(KEY, clean); } catch {}
  }
  return <IdentityContext.Provider value={{ name, setName }}>{children}</IdentityContext.Provider>;
}

export function useStaffName() {
  const context = useContext(IdentityContext);
  if (!context) throw new Error("Staff identity provider is missing.");
  return context;
}

/** "Signed in as …" chip in the staff header. Click to change the name used on acknowledgements. */
export function StaffIdentityChip() {
  const { name, setName } = useStaffName();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);
  const initials = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  if (editing) {
    return (
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => { event.preventDefault(); setName(draft); setEditing(false); }}
      >
        <label className="sr-only" htmlFor="staff-name">Your name</label>
        <input id="staff-name" ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => { setName(draft); setEditing(false); }}
          className="w-44 rounded-lg border border-white/35 bg-[#00274c] px-3 py-1.5 text-sm text-white" />
      </form>
    );
  }
  return (
    <button type="button" onClick={() => { setDraft(name); setEditing(true); }} title="Change the name saved on acknowledgements"
      className="flex cursor-pointer items-center gap-2 rounded-full border border-white/25 p-1 text-sm text-white hover:bg-white/10 2xl:pr-3">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-[#ffcb05] text-xs font-bold text-[#00274c]">{initials || "FD"}</span>
      <span className="hidden max-w-36 truncate 2xl:inline"><span className="text-white/60">Signed in as </span>{name}</span>
    </button>
  );
}
