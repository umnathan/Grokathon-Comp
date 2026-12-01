"use client";

import { useState } from "react";

import { sendJson } from "./api-client";

const buttonClass =
  "rounded-full bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60";

const drills = [
  {
    key: "late",
    title: "Dr. Lee 30 min late",
    detail: "Marks Dr. Lee late and asks staff before anyone is moved to Dr. Patel.",
    path: "/api/staff/scenarios/provider-late",
  },
  {
    key: "room",
    title: "Room 3 down",
    detail: "Takes Room 3 out with a failed exam light.",
    path: "/api/staff/scenarios/room-down",
  },
  {
    key: "noshow",
    title: "Patient no-show",
    detail: "Marks Grokky Balboa as a no-show and frees the room.",
    path: "/api/staff/scenarios/no-show",
  },
];

export function ScenarioPanel() {
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, path: string, title: string) {
    setPending(key);
    setError(null);
    setMessage(null);
    try {
      await sendJson(path, "POST", {});
      setMessage(`${title} is on Clinic Pulse.`);
    } catch (action) {
      setError(action instanceof Error ? action.message : "That scenario did not run.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">Scenarios</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#00274c]/80">
        These drills change the clinic on purpose. None of them call the next patient.
      </p>
      <div className="mt-6 space-y-4">
        {drills.map((drill) => (
          <article key={drill.key} className="rounded-2xl border border-[#00274c]/15 bg-white p-5">
            <h2 className="text-lg font-semibold">{drill.title}</h2>
            <p className="mt-1 text-sm text-[#00274c]/75">{drill.detail}</p>
            <button
              type="button"
              className={`${buttonClass} mt-4`}
              disabled={pending !== null}
              onClick={() => void run(drill.key, drill.path, drill.title)}
            >
              {pending === drill.key ? "Running…" : drill.title}
            </button>
          </article>
        ))}
      </div>
      {message ? <p className="mt-4 text-sm">{message}</p> : null}
      {error ? (
        <p className="mt-4 text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
