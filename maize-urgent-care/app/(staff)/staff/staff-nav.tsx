"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useStaffLocation } from "./staff-location";

type Counts = { redFlags: number; approvals: number; messages: number };

const links: { href: string; label: string; icon: string; badge?: (c: Counts) => number; urgent?: boolean; match: (path: string) => boolean }[] = [
  {
    href: "/staff/board",
    label: "Board",
    icon: "▦",
    badge: (c) => c.redFlags,
    urgent: true,
    match: (path) => path === "/staff" || path === "/staff/board" || path.startsWith("/staff/patients"),
  },
  { href: "/staff/approvals", label: "Approvals", icon: "✓", badge: (c) => c.approvals, match: (path) => path.startsWith("/staff/approvals") },
  { href: "/staff/flow", label: "Flow", icon: "⇉", match: (path) => path.startsWith("/staff/flow") },
  { href: "/staff/rooms", label: "Rooms", icon: "▢", match: (path) => path.startsWith("/staff/rooms") },
  { href: "/staff/doctors", label: "Doctors", icon: "⚕", match: (path) => path.startsWith("/staff/doctors") },
  { href: "/staff/insights", label: "Insights", icon: "↗", match: (path) => path.startsWith("/staff/insights") },
  { href: "/staff/scenario", label: "Scenario", icon: "⚡", match: (path) => path.startsWith("/staff/scenario") },
  { href: "/staff/pulse", label: "Pulse", icon: "♥", match: (path) => path.startsWith("/staff/pulse") },
  { href: "/staff/audit", label: "Audit", icon: "≡", match: (path) => path.startsWith("/staff/audit") },
];

const MUTE_KEY = "maize-staff-mute";

function chime() {
  try {
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    [880, 660].forEach((frequency, i) => {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.frequency.value = frequency;
      osc.type = "sine";
      gain.gain.setValueAtTime(0.0001, context.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + i * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + i * 0.18 + 0.25);
      osc.connect(gain).connect(context.destination);
      osc.start(context.currentTime + i * 0.18);
      osc.stop(context.currentTime + i * 0.18 + 0.3);
    });
    setTimeout(() => void context.close(), 800);
  } catch {}
}

export function StaffNav() {
  const pathname = usePathname();
  const { location } = useStaffLocation();
  const [counts, setCounts] = useState<Counts | null>(null);
  const [muted, setMuted] = useState(false);
  const lastFlags = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    try { setMuted(localStorage.getItem(MUTE_KEY) === "1"); } catch {}
  }, []);

  useEffect(() => {
    let ignore = false;
    lastFlags.current = null;
    async function load() {
      try {
        const response = await fetch(`/api/staff/counts${location ? `?location=${location.id}` : ""}`, { cache: "no-store" });
        if (!response.ok || ignore) return;
        const next = (await response.json()) as Counts;
        // A new unacknowledged red flag chimes once and badges the browser tab.
        if (lastFlags.current != null && next.redFlags > lastFlags.current && !mutedRef.current) chime();
        lastFlags.current = next.redFlags;
        setCounts(next);
      } catch {}
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { ignore = true; clearInterval(timer); };
  }, [location]);

  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, "").replace(/^🚩\s*/, "");
    document.title = counts?.redFlags ? `🚩 (${counts.redFlags}) ${base}` : base;
  }, [counts?.redFlags, pathname]);

  function toggleMute() {
    setMuted((value) => {
      try { localStorage.setItem(MUTE_KEY, value ? "0" : "1"); } catch {}
      return !value;
    });
  }

  return (
    <nav className="-mx-1 flex w-full items-center gap-0.5 overflow-x-auto whitespace-nowrap px-1 text-sm font-medium lg:w-auto lg:overflow-visible" aria-label="Staff">
      {links.map((link) => {
        const active = link.match(pathname);
        const badge = counts && link.badge ? link.badge(counts) : 0;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`relative flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 transition ${active ? "bg-white/15 text-white" : "hover:bg-white/10"}`}
          >
            <span aria-hidden="true" className="text-xs opacity-80">{link.icon}</span>
            {link.label}
            {badge > 0 ? (
              <span className={`ml-0.5 min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5 ${link.urgent ? "animate-pulse bg-red-600 text-white motion-reduce:animate-none" : "bg-[#ffcb05] text-[#00274c]"}`}
                aria-label={`${badge} ${link.urgent ? "unacknowledged red flags" : "pending"}`}>
                {badge}
              </span>
            ) : null}
          </Link>
        );
      })}
      {counts?.messages ? (
        <Link href="/staff/board" className="ml-1 rounded-lg px-2 py-1.5 text-xs hover:bg-white/10" title="Patients waiting on a message reply">
          ✉ <span className="font-bold">{counts.messages}</span>
        </Link>
      ) : null}
      <button type="button" onClick={toggleMute} aria-pressed={muted} title={muted ? "Red-flag chime is off" : "Red-flag chime is on"}
        className="ml-1 cursor-pointer rounded-lg px-2 py-1.5 text-xs hover:bg-white/10">
        {muted ? "🔕" : "🔔"}
      </button>
    </nav>
  );
}
