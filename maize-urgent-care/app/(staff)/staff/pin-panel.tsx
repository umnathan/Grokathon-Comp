"use client";

import { useState } from "react";

import { BodyModel3D } from "@/components/BodyModel3D";
import { BODY_PARTS } from "@/components/BodyMap";
import type { BodyPin } from "@/lib/bodyPin";

/** The exact spot the patient tapped at check-in, on the same 3D body. */
export function PatientPinPanel({
  bodyArea,
  bodyView,
  pin,
}: {
  bodyArea: string | null;
  bodyView: string | null;
  pin: BodyPin | null;
}) {
  const [view, setView] = useState<"front" | "back">(bodyView === "back" ? "back" : "front");
  const label = bodyArea === "general"
    ? "No specific spot (general symptoms)"
    : BODY_PARTS.find((part) => part.id === bodyArea)?.label ?? bodyArea ?? "Not recorded";

  return (
    <section className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-5" aria-labelledby="pin-panel-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="pin-panel-title" className="text-lg font-semibold">Where it hurts</h2>
        <span className="rounded-full bg-[#ffcb05] px-3 py-1 text-xs font-semibold">📍 {label}</span>
      </div>
      <p className="mt-1 text-sm text-[#00274c]/75">
        {pin ? "The exact spot the patient tapped at check-in." : "This visit has no exact pin, so the pin marks the middle of the reported area."}
      </p>
      <div className="mt-4">
        <BodyModel3D readOnly pin={pin} selected={bodyArea} view={view} onViewChange={setView} onSelect={() => {}} />
      </div>
    </section>
  );
}
