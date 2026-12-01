import { DISCLAIMER, esiLabel } from "./copy";
import { prisma } from "./db";
import { appendEvent } from "./events";
import {
  PAT_SYN_ALEX,
  PAT_SYN_JORDAN,
  PAT_SYN_RILEY,
  PAT_SYN_SAM,
  PROV_SYN_LEE,
  PROV_SYN_PATEL,
  ROOM_SYN_1,
  ROOM_SYN_2,
  ROOM_SYN_3,
  VISIT_SYN_ALEX,
  VISIT_SYN_JORDAN,
  VISIT_SYN_RILEY,
  VISIT_SYN_SAM,
} from "@/lib/seedIds";

const patients = [
  {
    id: PAT_SYN_ALEX,
    visitId: VISIT_SYN_ALEX,
    name: "Alex Rivera (synthetic)",
    age: 34,
    symptoms: "Chest tightness walking up stairs since this morning",
    bodyArea: "chest",
    bodyView: "front",
    checkInCode: "MAIZE-1042",
    esiLevel: 2 as const,
    arrivedAt: new Date("2026-12-02T14:00:00-05:00"),
    triageReason:
      "Chest tightness on stairs, no trouble breathing described. Queue as ESI 2. This is not a diagnosis.",
  },
  {
    id: PAT_SYN_JORDAN,
    visitId: VISIT_SYN_JORDAN,
    name: "Jordan Blake (synthetic)",
    age: 27,
    symptoms: "Twisted a knee playing basketball yesterday",
    bodyArea: "knees",
    bodyView: "front",
    checkInCode: "MAIZE-1043",
    esiLevel: 3 as const,
    arrivedAt: new Date("2026-12-02T14:05:00-05:00"),
    triageReason:
      "Knee pain after a twist. No red-flag phrase. Queue as ESI 3. This is not a diagnosis.",
  },
  {
    id: PAT_SYN_SAM,
    visitId: VISIT_SYN_SAM,
    name: "Sam Okonkwo (synthetic)",
    age: 41,
    symptoms: "Sore throat and a mild headache since last night",
    bodyArea: "head",
    bodyView: "front",
    checkInCode: "MAIZE-1044",
    esiLevel: 4 as const,
    arrivedAt: new Date("2026-12-02T14:02:00-05:00"),
    triageReason:
      "Sore throat and mild headache. Queue as ESI 4. This is not a diagnosis.",
  },
  {
    id: PAT_SYN_RILEY,
    visitId: VISIT_SYN_RILEY,
    name: "Riley Chen (synthetic)",
    age: 19,
    symptoms: "Needs a look at a small rash on the arm",
    bodyArea: "upper-arm",
    bodyView: "front",
    checkInCode: "MAIZE-1045",
    esiLevel: 5 as const,
    arrivedAt: new Date("2026-12-02T14:10:00-05:00"),
    triageReason:
      "Small rash, otherwise well. Queue as ESI 5. This is not a diagnosis.",
  },
];

/** Wipe clinic rows and load the synthetic seed. Safe to run again. */
export async function seedClinic(): Promise<{
  rooms: number;
  providers: number;
  patients: number;
}> {
  await prisma.message.deleteMany();
  await prisma.task.deleteMany();
  await prisma.event.deleteMany();
  await prisma.redFlagAcknowledgement.deleteMany();
  await prisma.visit.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.provider.deleteMany();
  await prisma.room.deleteMany();
  await prisma.idempotencyRecord.deleteMany();

  await prisma.room.createMany({
    data: [
      { id: ROOM_SYN_1, name: "Room 1", status: "available" },
      { id: ROOM_SYN_2, name: "Room 2", status: "available" },
      { id: ROOM_SYN_3, name: "Room 3", status: "available" },
    ],
  });

  await prisma.provider.createMany({
    data: [
      {
        id: PROV_SYN_LEE,
        name: "Dr. Lee (synthetic)",
        role: "physician",
        status: "available",
      },
      {
        id: PROV_SYN_PATEL,
        name: "Dr. Patel (synthetic)",
        role: "physician",
        status: "available",
      },
    ],
  });

  for (const patient of patients) {
    const label = esiLabel(patient.esiLevel);
    const statusPageText = `${label}. ${DISCLAIMER}`;

    await prisma.patient.create({
      data: {
        id: patient.id,
        name: patient.name,
        age: patient.age,
        symptoms: patient.symptoms,
        bodyArea: patient.bodyArea,
        bodyView: patient.bodyView,
        checkInCode: patient.checkInCode,
        status: "waiting",
        esiLevel: patient.esiLevel,
        esiLevelOriginal: patient.esiLevel,
        esiSource: "fallback",
        esiLabel: label,
        isDiagnosis: false,
        redFlags: [],
        escalate: false,
        triageReason: patient.triageReason,
        recommendedRole: "physician",
        waitEstimateMin: patient.esiLevel === 2 ? 10 : 25,
        statusPageText,
        arrivedAt: patient.arrivedAt,
        visit: { create: { id: patient.visitId } },
      },
    });

    await appendEvent({
      type: "patient.checked_in",
      actor: "patient",
      patientId: patient.id,
      idempotencyKey: `patient.checked_in:${patient.id}`,
      occurredAt: patient.arrivedAt,
      payload: {
        check_in_code: patient.checkInCode,
        body_area: patient.bodyArea,
        symptoms: patient.symptoms,
      },
    });

    await appendEvent({
      type: "triage.written",
      actor: "system",
      patientId: patient.id,
      idempotencyKey: `triage.written:${patient.id}:waiting`,
      occurredAt: new Date(patient.arrivedAt.getTime() + 60_000),
      payload: {
        esi_level: patient.esiLevel,
        esi_label: label,
        is_diagnosis: false,
        red_flags: [],
        escalate: false,
        from_status: "triaging",
        to_status: "waiting",
      },
    });
  }

  return {
    rooms: await prisma.room.count(),
    providers: await prisma.provider.count(),
    patients: await prisma.patient.count(),
  };
}

export async function clinicIsEmpty(): Promise<boolean> {
  const [rooms, patients] = await Promise.all([
    prisma.room.count(),
    prisma.patient.count(),
  ]);
  return rooms === 0 && patients === 0;
}
