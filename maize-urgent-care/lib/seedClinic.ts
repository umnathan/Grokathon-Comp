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

type SeedPatient = {
  id: string;
  visitId: string;
  name: string;
  age: number;
  symptoms: string;
  bodyArea: string;
  bodyView: string;
  checkInCode: string;
  esiLevel: 1 | 2 | 3 | 4 | 5;
  arrivedAt: Date;
  triageReason: string;
  redFlags?: string[];
  statusPageText?: string;
};

const patients: SeedPatient[] = [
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
    redFlags: ["exertional chest pain"],
    triageReason:
      "Exertional chest pain should be reviewed promptly. Queue as ESI 2. This is not a diagnosis.",
    statusPageText:
      "Very soon. A clinician will review this promptly. This is not a diagnosis. If this is an emergency call 911.",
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
      { id: ROOM_SYN_2, locationId: "east", name: "Room 2", status: "available" },
      { id: ROOM_SYN_3, locationId: "west", name: "Room 3", status: "available" },
      { id: "room_syn_east_1", locationId: "east", name: "Exam 1" },
      { id: "room_syn_east_2", locationId: "east", name: "Exam 2" },
      { id: "room_syn_west_1", locationId: "west", name: "Exam 1" },
      { id: "room_syn_west_2", locationId: "west", name: "Exam 2" },
    ],
  });

  await prisma.provider.createMany({
    data: [
      {
        id: PROV_SYN_LEE,
        careFocuses: ["general", "pediatric"],
        name: "Dr. Lee (synthetic)",
        role: "physician",
        status: "available",
      },
      {
        id: PROV_SYN_PATEL,
        careFocuses: ["general", "injury"],
        name: "Dr. Patel (synthetic)",
        role: "physician",
        status: "available",
      },
      { id: "prov_syn_east", locationId: "east", name: "Dr. Morgan (synthetic)", role: "physician", careFocuses: ["general", "pediatric"] },
      { id: "prov_syn_west", locationId: "west", name: "Dr. Brooks (synthetic)", role: "physician", careFocuses: ["general", "injury"], status: "with_patient" },
      { id: "prov_syn_east_injury", locationId: "east", name: "Dr. Rivera (synthetic)", role: "physician", careFocuses: ["general", "injury"] },
      { id: "prov_syn_west_pediatric", locationId: "west", name: "Dr. Singh (synthetic)", role: "physician", careFocuses: ["general", "pediatric"] },
    ],
  });

  for (const patient of patients) {
    const label = esiLabel(patient.esiLevel);
    const redFlags = patient.redFlags ?? [];
    const escalated = redFlags.length > 0;
    const status = escalated ? "escalated" : "waiting";
    const statusPageText = patient.statusPageText ?? `${label}. ${DISCLAIMER}`;

    await prisma.patient.create({
      data: {
        id: patient.id,
        locationId: patient.id === PAT_SYN_JORDAN ? "west" : patient.id === PAT_SYN_SAM || patient.id === PAT_SYN_RILEY ? "east" : "central",
        name: patient.name,
        age: patient.age,
        symptoms: patient.symptoms,
        bodyArea: patient.bodyArea,
        bodyView: patient.bodyView,
        checkInCode: patient.checkInCode,
        status,
        esiLevel: patient.esiLevel,
        esiLevelOriginal: patient.esiLevel,
        esiSource: "fallback",
        esiLabel: label,
        isDiagnosis: false,
        redFlags,
        escalate: escalated,
        triageReason: patient.triageReason,
        recommendedRole: "physician",
        waitEstimateMin: patient.esiLevel === 2 ? 10 : 25,
        statusPageText,
        arrivedAt: patient.arrivedAt,
        visit: { create: { id: patient.visitId } },
      },
    });

    if (redFlags.length > 0) {
      await prisma.redFlagAcknowledgement.createMany({
        data: redFlags.map((flag) => ({
          patientId: patient.id,
          flag,
          acknowledgedBy: null,
          acknowledgedAt: null,
        })),
      });
    }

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

    const triagedAt = new Date(patient.arrivedAt.getTime() + 60_000);
    await appendEvent({
      type: "triage.written",
      actor: "system",
      patientId: patient.id,
      idempotencyKey: `triage.written:${patient.id}:${status}`,
      occurredAt: triagedAt,
      payload: {
        esi_level: patient.esiLevel,
        esi_label: label,
        is_diagnosis: false,
        red_flags: redFlags,
        escalate: escalated,
        from_status: "triaging",
        to_status: status,
      },
    });

    if (escalated) {
      await appendEvent({
        type: "patient.escalated",
        actor: "system",
        patientId: patient.id,
        idempotencyKey: `patient.escalated:${patient.id}`,
        occurredAt: triagedAt,
        payload: {
          red_flags: redFlags,
          esi_level: patient.esiLevel,
        },
      });
    }
  }

  await prisma.patient.update({
    where: { id: PAT_SYN_ALEX },
    data: { providerId: PROV_SYN_LEE },
  });
  await prisma.room.update({
    where: { id: ROOM_SYN_2 },
    data: { status: "occupied" },
  });
  await prisma.patient.update({
    where: { id: PAT_SYN_SAM },
    data: {
      status: "called",
      roomId: ROOM_SYN_2,
      statusPageText: `Go to Room 2. ${DISCLAIMER}`,
    },
  });
  await prisma.room.update({
    where: { id: ROOM_SYN_3 },
    data: { status: "occupied" },
  });
  await prisma.patient.update({
    where: { id: PAT_SYN_JORDAN },
    data: {
      status: "called",
      roomId: ROOM_SYN_3,
      providerId: "prov_syn_west",
      statusPageText: `Go to Room 3. ${DISCLAIMER}`,
    },
  });

  return {
    rooms: await prisma.room.count(),
    providers: await prisma.provider.count(),
    patients: await prisma.patient.count(),
  };
}

export async function clinicIsEmpty(): Promise<boolean> {
  const [rooms, patients] = await Promise.all([
    prisma.room.count({ where: { id: { notIn: ["room_syn_east_1", "room_syn_east_2", "room_syn_west_1", "room_syn_west_2"] } } }),
    prisma.patient.count(),
  ]);
  return rooms === 0 && patients === 0;
}
