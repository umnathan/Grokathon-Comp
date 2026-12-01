"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { BodyMap } from "@/components/BodyMap";

const SYMPTOMS = [
  "Cough",
  "Sore throat",
  "Fever",
  "Headache",
  "Nausea",
  "Rash",
  "Sprain or twist",
  "exertional chest pain",
  "trouble breathing",
  "sudden face or arm weakness",
  "severe bleeding",
  "fainting",
  "suicidal",
];

const SYMPTOM_LABELS: Record<string, string> = {
  "exertional chest pain": "Chest pain when active",
  "trouble breathing": "Trouble breathing",
  "sudden face or arm weakness": "Sudden face or arm weakness",
  "severe bleeding": "Severe bleeding",
  fainting: "Fainting",
  suicidal: "Thoughts of self-harm",
};

function formatPhone(value: string): string {
  const raw = value.replace(/\D/g, "");
  const digits = (raw.length === 11 && raw.startsWith("1") ? raw.slice(1) : raw).slice(0, 10);
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)].filter(Boolean).join("-");
}

export function CheckInForm() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [pain, setPain] = useState(4);
  const [view, setView] = useState<"front" | "back">("front");
  const [bodyArea, setBodyArea] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function toggleSymptom(item: string) {
    setSymptoms((current) =>
      current.includes(item) ? current.filter((value) => value !== item) : [...current, item],
    );
  }

  async function submit() {
    setError(null);
    if (!bodyArea) {
      setError("Tap where it hurts.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/patients/check-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          dob,
          phone,
          reason,
          symptoms,
          pain,
          bodyArea,
          bodyView: view,
        }),
      });
      const body = (await response.json()) as { id?: string; error?: string };
      if (!response.ok || !body.id) {
        setError(body.error ?? "Check-in failed.");
        setPending(false);
        return;
      }
      router.push(`/patients/${body.id}`);
    } catch {
      setError("Check-in failed. Try again.");
      setPending(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-md px-5 py-8 text-[#00274C]">
      <p className="text-xs font-semibold tracking-[0.18em]">MAIZE URGENT CARE</p>
      <h1 className="mt-3 font-serif text-3xl">Check in</h1>
      <p className="mt-2 text-sm text-[#00274C]/70">
        Step {step + 1} of 3. This is not a diagnosis. If this is an emergency call 911.
      </p>
      <p className="mt-3 rounded-xl bg-[#FFCB05]/25 px-3 py-2 text-xs font-medium">Hackathon demo — use fictional names, dates of birth and phone numbers only.</p>
      <ol className="mt-5 grid grid-cols-3 gap-2 text-xs" aria-label="Check-in progress">
        {["Your details", "Symptoms", "Body map"].map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined} className={`rounded-lg px-2 py-2 text-center ${index === step ? "bg-[#00274C] font-semibold text-white" : index < step ? "bg-[#FFCB05] font-medium" : "bg-white text-[#00274C]/70"}`}>{index + 1}. {label}</li>
        ))}
      </ol>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[#00274C]/10">
        <div
          className="h-full bg-[#FFCB05]"
          style={{ width: `${((step + 1) / 3) * 100}%` }}
        />
      </div>

      {step === 0 ? (
        <section className="mt-8 space-y-4">
          <Field label="Name" value={name} onChange={setName} autoComplete="name" />
          <label className="block text-sm font-semibold">
            Date of birth
            <input
              type="date"
              value={dob}
              onChange={(event) => setDob(event.target.value)}
              className="mt-1 w-full rounded-2xl border border-[#00274C]/20 bg-white px-4 py-3 text-base font-normal"
            />
          </label>
          <Field label="Phone" value={phone} onChange={(value) => setPhone(formatPhone(value))} autoComplete="tel-national" inputMode="tel" placeholder="734-555-0100" />
        </section>
      ) : null}

      {step === 1 ? (
        <section className="mt-8 space-y-5">
          <label className="block text-sm font-semibold">
            Reason for the visit
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              className="mt-1 w-full rounded-2xl border border-[#00274C]/20 bg-white px-4 py-3 text-base font-normal"
              placeholder="What made you come in today?"
            />
          </label>
          <div>
            <p className="text-sm font-semibold">What else is going on?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {SYMPTOMS.map((item) => {
                const active = symptoms.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSymptom(item)}
                    className={`rounded-full border px-3 py-2 text-sm ${
                      active
                        ? "border-[#00274C] bg-[#FFCB05] font-semibold"
                        : "border-[#00274C]/20 bg-white"
                    }`}
                  >
                    {SYMPTOM_LABELS[item] ?? item}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className="text-sm font-semibold">Pain right now: {pain} / 10</p>
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={pain}
              onChange={(event) => setPain(Number(event.target.value))}
              className="mt-3 w-full accent-[#00274C]"
            />
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="mt-8">
          <p className="mb-3 text-sm text-[#00274C]/80">Select the area that best matches your symptoms. Use the front and back views to locate it.</p>
          <div className="flex gap-2">
            {(["front", "back"] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => {
                  setView(side);
                  setBodyArea(null);
                }}
                className={`rounded-full px-4 py-2 text-sm font-semibold capitalize ${
                  view === side ? "bg-[#00274C] text-[#FFCB05]" : "bg-white text-[#00274C]"
                }`}
              >
                {side}
              </button>
            ))}
          </div>
          <div className="mt-4 rounded-3xl bg-white p-4">
            <BodyMap view={view} selected={bodyArea} onSelect={setBodyArea} />
          </div>
          <p className="mt-3 text-sm">
            {bodyArea ? `Marked: ${bodyArea.replace("-", " ")} (${view}).` : "Tap the area that hurts."}
          </p>
        </section>
      ) : null}

      {error ? <p role="alert" className="mt-4 text-sm font-semibold text-[#8C2F00]">{error}</p> : null}

      <div className="mt-8 flex gap-3">
        {step > 0 ? (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStep((value) => value - 1);
            }}
            className="rounded-full border border-[#00274C]/20 px-5 py-3 font-semibold"
          >
            Back
          </button>
        ) : null}
        {step < 2 ? (
          <button
            type="button"
            onClick={() => {
              if (step === 0 && (!name.trim() || !dob || phone.replace(/\D/g, "").length < 7)) {
                setError("Name, date of birth, and phone are required.");
                return;
              }
              if (step === 1 && (reason.trim().length < 3 || symptoms.length === 0)) {
                setError("Add a reason and at least one symptom.");
                return;
              }
              setError(null);
              setStep((value) => value + 1);
            }}
            className="flex-1 rounded-full bg-[#00274C] px-5 py-3 font-semibold text-[#FFCB05]"
          >
            Continue
          </button>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => void submit()}
            className="flex-1 rounded-full bg-[#FFCB05] px-5 py-3 font-semibold text-[#00274C] disabled:opacity-60"
          >
            {pending ? "Processing check-in…" : "Finish check-in"}
          </button>
        )}
      </div>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
  autoComplete,
  inputMode,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  inputMode?: "tel" | "text";
  placeholder?: string;
}) {
  return (
    <label className="block text-sm font-semibold">
      {label}
      <input
        value={value}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-2xl border border-[#00274C]/20 bg-white px-4 py-3 text-base font-normal"
      />
    </label>
  );
}
