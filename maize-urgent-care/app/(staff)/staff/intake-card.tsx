"use client";

import { formatWhen } from "./format";
import { bodyAreaLabel, painScore, symptomSummary } from "./ui";

const COVERAGE: Record<string, string> = { not_provided: "Not provided", insured: "Insured", self_pay: "Self-pay / uninsured", unsure: "Not sure" };
const PLANS: Record<string, string> = { demo_commercial: "Commercial / employer plan", demo_medicaid: "Medicaid", demo_medicare: "Medicare", demo_other: "Other plan" };

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function PainScale({ score }: { score: number | null }) {
  if (score == null) return <p className="text-sm text-[#00274c]/60">Not reported</p>;
  const tone = score >= 7 ? "bg-red-600" : score >= 4 ? "bg-amber-400" : "bg-emerald-500";
  const word = score >= 7 ? "Severe" : score >= 4 ? "Moderate" : score >= 1 ? "Mild" : "No pain";
  return (
    <div>
      <p className="text-3xl font-bold tabular-nums">{score}<span className="text-base font-medium text-[#00274c]/60">/10 · {word}</span></p>
      <div className="mt-2 flex gap-1" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => <span key={i} className={`h-2.5 flex-1 rounded-sm ${i < score ? tone : "bg-slate-100"}`} />)}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between gap-4 border-b border-[#00274c]/5 py-1.5 text-sm last:border-0">
      <dt className="text-[#00274c]/60">{label}</dt>
      <dd className="text-right font-medium">{value ?? <span className="font-normal text-[#00274c]/45">Not provided</span>}</dd>
    </div>
  );
}

/** Everything the patient answered on the check-in form, grouped the way staff read it. */
export function IntakeCard({ payload, submittedAt, bodyArea, bodyView, symptoms }: { payload: Record<string, unknown>; submittedAt: string | null; bodyArea: string | null; bodyView: string | null; symptoms: string }) {
  const listed = /Symptoms:\s*([^.]+)\./i.exec(symptoms)?.[1]?.split(/,\s*/) ?? [];
  const checklist = Array.isArray(payload.symptom_checklist) ? (payload.symptom_checklist as unknown[]).filter((v): v is string => typeof v === "string") : listed;
  const pain = typeof payload.pain === "number" ? payload.pain : painScore(symptoms);
  const reason = text(payload.reason) ?? (symptomSummary(symptoms, 200) || null);
  const area = bodyArea ? bodyAreaLabel(bodyArea, bodyView) : null;
  const dependent = payload.check_in_for === "dependent";
  const emergency = [text(payload.emergency_name), text(payload.emergency_phone), text(payload.emergency_relationship)].filter(Boolean).join(" · ") || null;
  const insurance = [COVERAGE[String(payload.insurance_coverage)] ?? null, PLANS[String(payload.insurance_plan)] ?? null, text(payload.insurance_member_id) ? `Member ${text(payload.insurance_member_id)}` : null].filter(Boolean).join(" · ") || null;

  return (
    <section id="intake" className="mt-5 scroll-mt-28 rounded-2xl border border-[#00274c]/15 bg-white" aria-labelledby="intake-title">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#00274c]/10 bg-slate-50 px-5 py-3">
        <h2 id="intake-title" className="text-lg font-semibold">📋 Intake form</h2>
        <p className="text-xs text-[#00274c]/65">{submittedAt ? `Submitted ${formatWhen(submittedAt)} ET` : "Submitted by the patient"}{dependent ? " · by a caregiver" : ""}</p>
      </header>
      <div className="grid gap-5 p-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">Reason for visit</p>
          <p className="mt-1 text-lg font-semibold leading-snug">{reason ?? "Not provided"}</p>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">Symptoms checked</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {checklist.length ? checklist.map((item) => (
              <span key={item} className="rounded-full bg-[#00274c]/5 px-3 py-1 text-sm">{item.replace(/^Other:\s*/, "Other: ")}</span>
            )) : <span className="text-sm text-[#00274c]/60">None selected</span>}
          </div>
          <dl className="mt-4 grid gap-x-8 sm:grid-cols-2">
            <Row label="Started" value={text(payload.symptom_onset)} />
            <Row label="Where it hurts" value={area} />
          </dl>
        </div>
        <div className="rounded-xl bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">Pain</p>
          <div className="mt-1"><PainScale score={pain} /></div>
        </div>
        <div className="lg:col-span-3 grid gap-5 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">Health history</p>
            <dl className="mt-1">
              <Row label="Allergies" value={text(payload.allergies)} />
              <Row label="Medications" value={text(payload.medications)} />
              <Row label="Medical history" value={text(payload.medical_history)} />
            </dl>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">Contact &amp; coverage (demo)</p>
            <dl className="mt-1">
              <Row label="Date of birth" value={text(payload.dob)} />
              <Row label="Phone" value={text(payload.phone)} />
              {dependent ? <Row label="Caregiver" value={text(payload.caregiver_relationship)} /> : null}
              <Row label="Emergency contact" value={emergency} />
              <Row label="Insurance" value={insurance} />
              <Row label="Pharmacy" value={text(payload.preferred_pharmacy)} />
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
