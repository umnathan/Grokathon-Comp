"use client";

import { useState } from "react";

const BUTTONS = [
  ["Dr. Lee 30 min late", "/api/staff/scenarios/provider-late"],
  ["Room 3 down", "/api/staff/scenarios/room-down"],
  ["Patient no-show", "/api/staff/scenarios/no-show"],
  ["Called patient not responding", "/api/staff/scenarios/no-response"],
  ["Long wait", "/api/staff/scenarios/long-wait"],
  ["Estimate drift", "/api/staff/scenarios/estimate-drift"],
] as const;

export function ScenarioPanel() {
  const [notice, setNotice] = useState("");

  async function run(path: string) {
    const response = await fetch(path, { method: "POST" });
    const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string; issue?: string };
    setNotice(response.ok ? body.issue || "Done." : body.message || "That did not work.");
  }

  return (
    <div>
      <h1 className="text-3xl font-semibold text-[#00274c]">Scenario</h1>
      <p className="mt-2 max-w-xl text-sm text-[#00274c]/80">
        Each button writes the same event a real disruption would, then asks Clinic Pulse what to do. Sam Okonkwo is called in Room 2. Jordan Blake is called in Room 3, so Room 3 down has someone to move. Alex Rivera is assigned to Dr. Lee.
      </p>
      {notice ? <p className="mt-4 rounded-2xl border border-[#00274c]/15 bg-white px-4 py-3 text-sm">{notice}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {BUTTONS.map(([label, path]) => (
          <button key={path} className="rounded-full border border-[#00274c] px-4 py-2 text-sm font-semibold text-[#00274c]" type="button" onClick={() => void run(path)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
