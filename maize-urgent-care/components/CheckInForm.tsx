"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";

import { BodyMap } from "@/components/BodyMap";

const SYMPTOMS = [
  "Cough",
  "Sore throat",
  "Fever",
  "Headache",
  "Nausea",
  "Vomiting",
  "Diarrhea",
  "Ear pain",
  "Dizziness",
  "Congestion",
  "Painful urination",
  "Rash",
  "Sprain or twist",
  "exertional chest pain",
  "trouble breathing",
  "sudden face or arm weakness",
  "severe bleeding",
  "fainting",
  "suicidal",
  "Other",
  "No additional symptoms",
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
  const [checkInFor, setCheckInFor] = useState<"self" | "dependent">("self");
  const [caregiverRelationship, setCaregiverRelationship] = useState("");
  const [insuranceCoverage, setInsuranceCoverage] = useState("not_provided");
  const [insurancePlan, setInsurancePlan] = useState("");
  const [memberId, setMemberId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [symptomOnset, setSymptomOnset] = useState("");
  const [allergies, setAllergies] = useState("");
  const [medications, setMedications] = useState("");
  const [medicalHistory, setMedicalHistory] = useState("");
  const [otherSymptoms, setOtherSymptoms] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [pain, setPain] = useState(0);
  const [view, setView] = useState<"front" | "back">("front");
  const [bodyArea, setBodyArea] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function toggleSymptom(item: string) {
    setSymptoms((current) =>
      current.includes(item) ? current.filter((value) => value !== item) : item === "No additional symptoms" ? [item] : [...current.filter(value=>value!=="No additional symptoms"), item],
    );
  }

  function changeStep(next: number) {
    setError(null);
    setStep(next);
    window.scrollTo({top:0,behavior:"instant"});
  }

  async function submit() {
    setError(null);
    if (!bodyArea) {
      setError("Choose a body region or general symptoms.");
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
          symptoms: symptoms.map(item => item === "Other" ? "Other: " + otherSymptoms.trim() : item),
          checkInFor,
          caregiverRelationship,
          insuranceCoverage,
          insurancePlan,
          insuranceMemberId: insuranceCoverage === "insured" && memberId ? "DEMO-"+memberId : undefined,
          insuranceGroupId: insuranceCoverage === "insured" && groupId ? "DEMO-"+groupId : undefined,
          symptomOnset,
          allergies,
          medications,
          medicalHistory,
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
    <main className="mx-auto min-h-screen w-full max-w-4xl px-5 py-8 sm:px-8 lg:px-10 lg:py-12 text-[#00274C]">
      <div className="flex items-center justify-between gap-4"><p className="text-xs font-semibold tracking-[0.18em]">MAIZE URGENT CARE</p><Link href="/" className="text-sm font-semibold underline underline-offset-4">← Home</Link></div>
      <h1 className="mt-3 font-serif text-3xl sm:text-4xl">Check in</h1>
      <p className="mt-2 text-sm text-[#00274C]/70">
        Step {step + 1} of 4. This is not a diagnosis. If this is an emergency call 911.
      </p>
      <p className="mt-3 rounded-xl bg-[#FFCB05]/25 px-3 py-2 text-xs font-medium">Hackathon demo — use fictional patient details only. Do not enter real insurance or personal information.</p>
      <ol className="mt-5 grid grid-cols-4 gap-2 text-xs" aria-label="Check-in progress">
        {["Your details", "Symptoms", "Body map", "Review"].map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined} className={`rounded-lg px-2 py-2 text-center ${index === step ? "bg-[#00274C] font-semibold text-white" : index < step ? "bg-[#FFCB05] font-medium" : "bg-white text-[#00274C]/70"}`}>{index + 1}. {label}</li>
        ))}
      </ol>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[#00274C]/10">
        <div
          className="h-full bg-[#FFCB05]"
          style={{ width: `${((step + 1) / 4) * 100}%` }}
        />
      </div>

      {step === 0 ? (
        <section className="mt-8 grid gap-4 rounded-3xl bg-white p-5 sm:grid-cols-2 sm:p-8">
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-semibold">Who are you checking in?</legend>
            <div className="mt-2 grid grid-cols-2 gap-3">
              {([["self","Myself"],["dependent","My child / dependent"]] as const).map(([value,label])=>(
                <button key={value} type="button" aria-pressed={checkInFor===value} onClick={()=>setCheckInFor(value)} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${checkInFor===value?"border-[#00274C] bg-[#FFCB05]":"border-[#00274C]/20 bg-white"}`}>{label}</button>
              ))}
            </div>
          </fieldset>
          {checkInFor==="dependent" ? <label className="block text-sm font-semibold sm:col-span-2">
            Your relationship to the patient
            <select value={caregiverRelationship} onChange={e=>setCaregiverRelationship(e.target.value)} className="mt-1 w-full rounded-xl border border-[#00274C]/20 bg-white px-4 py-3 font-normal">
              <option value="">Choose relationship</option><option value="parent">Parent</option><option value="guardian">Legal guardian</option><option value="other">Other caregiver</option>
            </select>
            <span className="mt-2 block text-xs font-normal text-[#00274C]/70">Enter the patient’s name and date of birth, and a caregiver’s contact number.</span>
          </label> : null}
          <div className="sm:col-span-2"><Field label={checkInFor==="dependent"?"Patient’s name":"Name"} value={name} onChange={setName} autoComplete="off" /></div>
          <label className="block text-sm font-semibold">
            {checkInFor==="dependent"?"Patient’s date of birth":"Date of birth"}
            <input
              type="date"
              value={dob}
              max={new Date().toISOString().slice(0,10)}
              onChange={(event) => setDob(event.target.value)}
              className="mt-1 w-full rounded-2xl border border-[#00274C]/20 bg-white px-4 py-3 text-base font-normal"
            />
          </label>
          <Field label={checkInFor==="dependent"?"Caregiver’s phone":"Phone"} value={phone} onChange={(value) => setPhone(formatPhone(value))} autoComplete="tel-national" inputMode="tel" placeholder="734-555-0100" />
          <fieldset className="mt-2 border-t border-[#00274C]/15 pt-5 sm:col-span-2">
            <legend className="sr-only">Insurance information</legend>
            <h2 className="text-lg font-semibold">Insurance information <span className="text-xs font-normal text-[#00274C]/70">(optional)</span></h2>
            <p className="mt-1 text-xs text-[#00274C]/70">Fictional coverage only. Use made-up member and group numbers, never your real insurance card.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold">Coverage
                <select value={insuranceCoverage} onChange={e=>{setInsuranceCoverage(e.target.value);setInsurancePlan("");setMemberId("");setGroupId("");}} className="mt-1 w-full rounded-xl border border-[#00274C]/20 bg-white px-4 py-3 font-normal">
                  <option value="not_provided">Skip for now</option><option value="insured">I have insurance</option><option value="self_pay">Self-pay / uninsured</option><option value="unsure">Not sure</option>
                </select>
              </label>
              {insuranceCoverage==="insured"?<label className="block text-sm font-semibold">Example plan type
                <select value={insurancePlan} onChange={e=>setInsurancePlan(e.target.value)} className="mt-1 w-full rounded-xl border border-[#00274C]/20 bg-white px-4 py-3 font-normal">
                  <option value="">Choose plan type (optional)</option><option value="demo_commercial">Commercial / employer plan</option><option value="demo_medicaid">Medicaid</option><option value="demo_medicare">Medicare</option><option value="demo_other">Other plan</option>
                </select>
              </label>:null}
              {insuranceCoverage==="insured" ? <>
                <label className="block text-sm font-semibold">Member ID (fictional)
                  <div className="mt-1 flex items-center rounded-xl border border-[#00274C]/20 bg-white"><span className="pl-3 text-xs text-[#00274C]/60">DEMO-</span><input value={memberId} onChange={e=>setMemberId(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16))} placeholder="123456789" autoComplete="off" className="w-full min-w-0 rounded-xl px-2 py-3 font-normal"/></div>
                </label>
                <label className="block text-sm font-semibold">Group number (fictional)
                  <div className="mt-1 flex items-center rounded-xl border border-[#00274C]/20 bg-white"><span className="pl-3 text-xs text-[#00274C]/60">DEMO-</span><input value={groupId} onChange={e=>setGroupId(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,16))} placeholder="100200" autoComplete="off" className="w-full min-w-0 rounded-xl px-2 py-3 font-normal"/></div>
                </label>
                <button type="button" onClick={()=>{setMemberId("123456789");setGroupId("100200");}} className="text-sm font-semibold underline underline-offset-4 cursor-pointer sm:col-span-2 text-left">Use sample insurance numbers</button>
              </>:null}
            </div>
          </fieldset>
        </section>
      ) : null}

      {step === 1 ? (
        <section className="mt-8 space-y-6 rounded-3xl bg-white p-5 sm:p-8">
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
            <p className="text-sm font-semibold">What symptoms are you experiencing?</p>
            <p className="mt-1 text-xs text-[#00274C]/70">Select all that apply, choose Other, or select No additional symptoms if you already explained everything.</p>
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
            {symptoms.includes("Other") ? <label className="mt-4 block text-sm font-semibold">Describe other symptoms
              <textarea value={otherSymptoms} onChange={e=>setOtherSymptoms(e.target.value)} rows={3} placeholder="Describe the symptoms in your own words" className="mt-1 w-full rounded-xl border border-[#00274C]/20 bg-white px-4 py-3 font-normal" />
            </label>:null}
          </div>
          <label className="block text-sm font-semibold">When did the symptoms start? (optional)
            <select value={symptomOnset} onChange={e=>setSymptomOnset(e.target.value)} className="mt-2 w-full rounded-xl border border-[#00274C]/20 bg-white px-4 py-3 font-normal">
              <option value="">Select duration</option><option value="today">Today</option><option value="1-2 days">1–2 days ago</option><option value="3-7 days">3–7 days ago</option><option value="over a week">More than a week ago</option><option value="unsure">Not sure</option>
            </select>
          </label>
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
            <div className="flex justify-between text-xs text-[#00274C]/70"><span>0 · No pain</span><span>10 · Worst pain</span></div>
          </div>
          <details className="rounded-2xl border border-[#00274C]/15 p-4" open>
            <summary className="cursor-pointer font-semibold">Medical background (optional)</summary>
            <p className="mt-2 text-xs text-[#00274C]/70">Fictional details only. Leave blank if you prefer to discuss them with staff.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Field label="Medication allergies" value={allergies} onChange={setAllergies} placeholder="None known, or list allergies" />
              <Field label="Current medications" value={medications} onChange={setMedications} placeholder="Medication names, if any" />
              <div className="sm:col-span-2"><Field label="Relevant medical history" value={medicalHistory} onChange={setMedicalHistory} placeholder="Conditions, recent procedures or other concerns" /></div>
            </div>
          </details>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="mt-8">
          <p className="mb-3 text-sm text-[#00274C]/80">Rotate the model and tap a region, or choose a precise location from the list. Select general symptoms if there is no specific location.</p>
          <div className="rounded-3xl bg-white p-4">
            <BodyMap view={view} selected={bodyArea} onSelect={setBodyArea} onViewChange={setView} />
          </div>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="mt-8 space-y-4 rounded-3xl bg-white p-5 sm:p-8">
          <h2 className="font-serif text-2xl">Review your check-in</h2>
          <p className="text-sm text-[#00274C]/70">Make sure the fictional information is correct before sending it to the clinic.</p>
          <div className="rounded-xl border border-[#00274C]/15 p-4">
            <div className="flex justify-between"><h3 className="font-semibold">Patient details</h3><button type="button" onClick={()=>changeStep(0)} className="cursor-pointer text-sm font-semibold underline">Edit</button></div>
            <p className="mt-2 break-words text-sm">{name} · {dob}</p><p className="text-sm">{phone}{checkInFor==="dependent"?" · caregiver ("+caregiverRelationship+")":""}</p>
            <p className="mt-2 text-sm">Coverage: {insuranceCoverage==="insured"?"Insured (demo)":insuranceCoverage==="self_pay"?"Self-pay":insuranceCoverage==="unsure"?"Not sure":"Not provided"}</p>
          </div>
          <div className="rounded-xl border border-[#00274C]/15 p-4">
            <div className="flex justify-between"><h3 className="font-semibold">Symptoms and history</h3><button type="button" onClick={()=>changeStep(1)} className="cursor-pointer text-sm font-semibold underline">Edit</button></div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{reason}</p>
            <p className="mt-1 text-sm">{symptoms.map(item=>item==="Other"?otherSymptoms:item).join(", ")} · Pain {pain}/10</p>
            {symptomOnset?<p className="mt-1 text-sm">Started: {symptomOnset}</p>:null}
            {allergies?<p className="mt-1 break-words text-sm">Allergies: {allergies}</p>:null}
            {medications?<p className="mt-1 break-words text-sm">Medications: {medications}</p>:null}
            {medicalHistory?<p className="mt-1 break-words text-sm">History: {medicalHistory}</p>:null}
          </div>
          <div className="rounded-xl border border-[#00274C]/15 p-4">
            <div className="flex justify-between"><h3 className="font-semibold">Body region</h3><button type="button" onClick={()=>changeStep(2)} className="cursor-pointer text-sm font-semibold underline">Edit</button></div>
            <p className="mt-2 text-sm capitalize">{bodyArea?.replaceAll("-"," ") ?? "Not selected"}{bodyArea && bodyArea!=="general"?" · "+view:""}</p>
          </div>
          <p className="rounded-xl bg-[#FFCB05]/20 p-3 text-xs">This demonstration does not verify insurance, provide medical advice, or replace clinician review.</p>
        </section>
      ) : null}

      {error ? <p role="alert" className="mt-4 text-sm font-semibold text-[#8C2F00]">{error}</p> : null}

      <div className="mt-8 flex gap-3 sm:ml-auto sm:max-w-md">
        {step > 0 ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setError(null);
              changeStep(step-1);
            }}
            className="rounded-full border border-[#00274C]/20 bg-white px-5 py-3 font-semibold hover:bg-slate-100 active:bg-slate-200 cursor-pointer select-none transition-[transform,background-color,box-shadow] duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00274C] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            ← Back
          </button>
        ) : null}
        {step < 3 ? (
          <button
            type="button"
            onClick={() => {
              if (step === 0 && (name.trim().length < 2 || !dob || dob > new Date().toISOString().slice(0,10) || phone.replace(/\D/g, "").length !== 10)) {
                setError("Enter a patient name, valid date of birth, and 10-digit phone number.");
                return;
              }
              if (step === 0 && checkInFor === "dependent" && !caregiverRelationship) {
                setError("Choose your relationship to the patient.");
                return;
              }
              if (step === 1 && (reason.trim().length < 3 || symptoms.length === 0)) {
                setError("Add a reason and at least one symptom.");
                return;
              }
              setError(null);
              if (step === 1 && symptoms.includes("Other") && !otherSymptoms.trim()) {
                setError("Describe your other symptoms before continuing.");
                return;
              }
              if (step === 2 && !bodyArea) { setError("Choose a body region or general symptoms."); return; }
              changeStep(step+1);
            }}
            className="flex-1 rounded-full bg-[#00274C] px-5 py-3 font-semibold text-[#FFCB05] shadow-sm hover:bg-[#123d66] hover:shadow-md active:bg-[#001b35] active:shadow-none cursor-pointer select-none transition-[transform,background-color,box-shadow] duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00274C] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            Continue →
          </button>
        ) : (
          <button
            type="button"
            disabled={pending}
            onClick={() => void submit()}
            className="flex-1 rounded-full bg-[#FFCB05] px-5 py-3 font-semibold text-[#00274C] shadow-sm hover:bg-[#f2bf00] active:bg-[#dda900] active:shadow-none disabled:opacity-60 cursor-pointer select-none transition-[transform,background-color,box-shadow] duration-150 ease-out active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00274C] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            {pending ? <span className="inline-flex items-center justify-center gap-2"><span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-[#00274C]/25 border-t-[#00274C] motion-reduce:animate-none" />Processing check-in…</span> : "Finish check-in →"}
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
