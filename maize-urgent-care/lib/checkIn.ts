import { DISCLAIMER } from "@/lib/copy";
import { prisma } from "@/lib/db";
import { type BodyPin, parseBodyPin } from "@/lib/bodyPin";
import { appendEvent } from "@/lib/events";
import { DEFAULT_LOCATION, findMaizeLocation, type LocationId } from "@/lib/locations";
import { runTriageFallback } from "@/lib/triage";
import { postGrokWebhook } from "@/lib/webhooks";

export type CheckInInput = {
  locationId?: LocationId;
  name: string;
  dob: string;
  phone: string;
  reason: string;
  symptoms: string[];
  pain: number;
  bodyArea: string;
  bodyView: "front" | "back";
  bodyPin?: BodyPin | null;
  checkInFor?: "self" | "dependent";
  caregiverRelationship?: "parent" | "guardian" | "other";
  insuranceCoverage?: "not_provided" | "insured" | "self_pay" | "unsure";
  insurancePlan?: "demo_commercial" | "demo_medicaid" | "demo_medicare" | "demo_other";
  insuranceMemberId?: string;
  insuranceGroupId?: string;
  symptomOnset?: string;
  allergies?: string;
  medications?: string;
  medicalHistory?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  emergencyRelationship?: string;
  preferredPharmacy?: string;
};

export class CheckInError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "CheckInError";
  }
}

export function ageFromDob(dob: string, now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const born = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(born.getTime()) || born > now) return null;
  let age = now.getFullYear() - born.getFullYear();
  const month = now.getMonth() - born.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < born.getDate())) age -= 1;
  if (age < 0 || age > 120) return null;
  return age;
}

export function parseCheckIn(body: unknown): CheckInInput {
  if (!body || typeof body !== "object") {
    throw new CheckInError("Check-in body must be a JSON object.");
  }
  const record = body as Record<string, unknown>;
  const location = findMaizeLocation(record.locationId ?? DEFAULT_LOCATION);
  if (!location) throw new CheckInError("Choose a Maize location.");
  const name = stringField(record.name, "Name");
  const dob = stringField(record.dob, "Date of birth");
  const phone = stringField(record.phone, "Phone");
  const reason = stringField(record.reason, "Reason for visit");
  const bodyArea = stringField(record.bodyArea, "Where it hurts");
  const bodyView = record.bodyView === "back" ? "back" : record.bodyView === "front" ? "front" : null;
  if (!bodyView) throw new CheckInError("Choose the front or the back of the body map.");
  if (!Array.isArray(record.symptoms) || record.symptoms.some((item) => typeof item !== "string")) {
    throw new CheckInError("Choose at least one symptom.");
  }
  const symptoms = record.symptoms.map((item) => item.trim()).filter(Boolean);
  if (symptoms.length === 0) throw new CheckInError("Choose at least one symptom.");
  if (name.length < 2) throw new CheckInError("Enter the name you want on the board.");
  if (reason.length < 3) throw new CheckInError("Tell us the reason for the visit.");
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) throw new CheckInError("Enter a phone number.");
  const age = ageFromDob(dob);
  if (age == null) throw new CheckInError("Enter a real date of birth.");
  const pain = record.pain;
  if (typeof pain !== "number" || !Number.isInteger(pain) || pain < 0 || pain > 10) {
    throw new CheckInError("Pain scale is a whole number from 0 to 10.");
  }
  const checkInFor = record.checkInFor === "dependent" ? "dependent" : "self";
  const relationship = record.caregiverRelationship;
  const caregiverRelationship = checkInFor === "dependent" && (relationship === "parent" || relationship === "guardian" || relationship === "other") ? relationship : undefined;
  if (checkInFor === "dependent" && !caregiverRelationship) throw new CheckInError("Choose your relationship to the patient.");
  const coverage = record.insuranceCoverage;
  const insuranceCoverage = coverage === "insured" || coverage === "self_pay" || coverage === "unsure" ? coverage : "not_provided";
  const plan = record.insurancePlan;
  const insurancePlan = insuranceCoverage === "insured" && (plan === "demo_commercial" || plan === "demo_medicaid" || plan === "demo_medicare" || plan === "demo_other") ? plan : undefined;
  function demoNumber(value: unknown, label: string) {
    if (value == null || value === "") return undefined;
    if (typeof value !== "string" || !/^DEMO-[A-Z0-9]{1,16}$/.test(value)) throw new CheckInError(label + " must use a fictional DEMO- identifier.");
    return value;
  }
  const insuranceMemberId = insuranceCoverage === "insured" ? demoNumber(record.insuranceMemberId, "Member ID") : undefined;
  const insuranceGroupId = insuranceCoverage === "insured" ? demoNumber(record.insuranceGroupId, "Group number") : undefined;
  const allowedOnsets = ["today","1-2 days","3-7 days","over a week","unsure"];
  const symptomOnset = typeof record.symptomOnset === "string" && allowedOnsets.includes(record.symptomOnset) ? record.symptomOnset : undefined;
  function optionalNote(value: unknown) {
    if (typeof value !== "string") return undefined;
    return value.trim().slice(0,500) || undefined;
  }
  const emergencyName = optionalNote(record.emergencyName)?.slice(0,100);
  const emergencyPhone = optionalNote(record.emergencyPhone);
  const emergencyRelationship = optionalNote(record.emergencyRelationship)?.slice(0,50);
  if (emergencyName || emergencyPhone || emergencyRelationship) {
    if (!emergencyName || !emergencyPhone || !/^\d{3}-\d{3}-\d{4}$/.test(emergencyPhone)) throw new CheckInError("Enter an emergency contact name and 10-digit phone number, or leave the section blank.");
  }
  const preferredPharmacy = optionalNote(record.preferredPharmacy)?.slice(0,150);
  return { bodyPin: bodyArea === "general" ? null : parseBodyPin(record.bodyPin), locationId: location.id, emergencyName, emergencyPhone, emergencyRelationship, preferredPharmacy, name, dob, phone, reason, symptoms, pain, bodyArea, bodyView, checkInFor, caregiverRelationship, insuranceCoverage, insurancePlan, insuranceMemberId, insuranceGroupId, symptomOnset, allergies: optionalNote(record.allergies), medications: optionalNote(record.medications), medicalHistory: optionalNote(record.medicalHistory) };
}

function stringField(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new CheckInError(`${label} is required.`);
  }
  return value.trim();
}

function symptomSummary(input: CheckInInput): string {
  return `${input.reason} Symptoms: ${input.symptoms.join("; ")}. Pain ${input.pain}/10.${input.symptomOnset ? " Onset: "+input.symptomOnset+"." : ""}`;
}

async function uniqueCheckInCode(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = `MAIZE-${Math.floor(1000 + Math.random() * 9000)}`;
    const existing = await prisma.patient.findUnique({ where: { checkInCode: code } });
    if (!existing) return code;
  }
  throw new CheckInError("Could not assign a check-in code. Try again.", 500);
}

export async function createCheckIn(input: CheckInInput) {
  const age = ageFromDob(input.dob);
  if (age == null) throw new CheckInError("Enter a real date of birth.");
  const checkInCode = await uniqueCheckInCode();
  const symptoms = symptomSummary(input);
  const arrivedAt = new Date();

  const patient = await prisma.patient.create({
    data: {
      locationId: input.locationId ?? DEFAULT_LOCATION,
      name: input.name,
      age,
      symptoms,
      bodyArea: input.bodyArea,
      bodyView: input.bodyView,
      bodyPin: input.bodyPin ?? undefined,
      checkInCode,
      status: "checked_in",
      isDiagnosis: false,
      redFlags: [],
      arrivedAt,
      statusPageText: `We have your check-in. ${DISCLAIMER}`,
      visit: { create: {} },
    },
  });

  await appendEvent({
    type: "patient.checked_in",
    actor: "patient",
    patientId: patient.id,
    idempotencyKey: `patient.checked_in:${patient.id}`,
    occurredAt: arrivedAt,
    payload: {
      check_in_code: checkInCode,
      body_area: input.bodyArea,
      body_view: input.bodyView,
      body_pin: input.bodyPin ?? null,
      symptoms,
      dob: input.dob,
      phone: input.phone,
      reason: input.reason,
      symptom_checklist: input.symptoms,
      check_in_for: input.checkInFor ?? "self",
      caregiver_relationship: input.caregiverRelationship ?? null,
      insurance_coverage: input.insuranceCoverage ?? "not_provided",
      insurance_plan: input.insurancePlan ?? null,
      insurance_member_id: input.insuranceMemberId ?? null,
      insurance_group_id: input.insuranceGroupId ?? null,
      symptom_onset: input.symptomOnset ?? null,
      allergies: input.allergies ?? null,
      medications: input.medications ?? null,
      medical_history: input.medicalHistory ?? null,
      emergency_name: input.emergencyName ?? null,
      emergency_phone: input.emergencyPhone ?? null,
      emergency_relationship: input.emergencyRelationship ?? null,
      preferred_pharmacy: input.preferredPharmacy ?? null,
      pain: input.pain,
    },
  });

  await prisma.patient.update({
    where: { id: patient.id },
    data: { status: "triaging" },
  });

  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const idempotencyKey = `patient.checked_in:${patient.id}`;
  let triage: "webhook" | "fallback" = "fallback";

  try {
    const posted = await postGrokWebhook({
      env: "GROKBOT_TRIAGE_WEBHOOK_URL",
      idempotencyKey,
      body: {
        event: "patient.checked_in",
        idempotency_key: idempotencyKey,
        occurred_at: arrivedAt.toISOString(),
        callback_url: `${base}/api/patients/${patient.id}`,
        patient: {
          id: patient.id,
          name: input.name,
          age,
          check_in_code: checkInCode,
          symptoms,
          body_area: input.bodyArea,
          body_view: input.bodyView,
          status: "triaging",
          arrived_at: arrivedAt.toISOString(),
        },
      },
    });
    if (posted.delivered && posted.status >= 200 && posted.status < 300) {
      triage = "webhook";
    } else {
      await runTriageFallback(patient.id);
    }
  } catch {
    await runTriageFallback(patient.id);
  }

  const fresh = await prisma.patient.findUnique({ where: { id: patient.id } });
  return {
    id: patient.id,
    checkInCode,
    status: fresh?.status ?? "triaging",
    triage,
  };
}
