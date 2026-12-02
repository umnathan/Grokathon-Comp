import { Prisma, type Actor, type EsiSource } from "@prisma/client";

import { esiLabel } from "@/lib/copy";
import { prisma } from "@/lib/db";

/**
 * Earlier-today visits for the Insights page and the approvals history.
 * Every row is synthetic and labelled as such. Ids start with `pat_hist_`,
 * so loading twice adds nothing.
 */
const VISITS: {
  name: string; location: "central" | "east" | "west"; reason: string; area: string; esi: 1 | 2 | 3 | 4 | 5;
  source: EsiSource; hoursAgo: number; waitMin: number; stayMin: number; outcome: "completed" | "walked_out" | "no_show";
  flag?: string; feedback?: [number, number, number]; message?: string; avsRejected?: boolean;
}[] = [
  { name: "Tensor Flowers", location: "central", reason: "Sprained ankle playing soccer", area: "left-ankle", esi: 4, source: "bot", hoursAgo: 10.5, waitMin: 18, stayMin: 52, outcome: "completed", feedback: [5, 4, 5] },
  { name: "Lana Langmodel", location: "central", reason: "Sore throat and fever for two days", area: "neck", esi: 4, source: "bot", hoursAgo: 9.8, waitMin: 22, stayMin: 41, outcome: "completed", feedback: [5, 4, 5], message: "Is there water in the waiting room?" },
  { name: "Gene Erative", location: "east", reason: "Deep cut on hand from kitchen knife", area: "right-hand", esi: 3, source: "bot", hoursAgo: 9.1, waitMin: 12, stayMin: 64, outcome: "completed", feedback: [4, 4, 5] },
  { name: "Max Tokens", location: "west", reason: "Chest tightness when climbing stairs", area: "chest", esi: 2, source: "bot", hoursAgo: 8.6, waitMin: 4, stayMin: 95, outcome: "completed", flag: "exertional chest pain", feedback: [5, 5, 5] },
  { name: "Penny Prompt", location: "central", reason: "Rash on forearm", area: "left-forearm", esi: 5, source: "bot", hoursAgo: 8.2, waitMin: 35, stayMin: 30, outcome: "completed", feedback: [4, 3, 4] },
  { name: "Cass Cache", location: "east", reason: "Lower back pain after lifting boxes", area: "lower-back", esi: 4, source: "staff", hoursAgo: 7.4, waitMin: 27, stayMin: 48, outcome: "completed", feedback: [4, 3, 5], message: "How much longer is the wait?" },
  { name: "Bitsy Grokowski", location: "west", reason: "Ear pain", area: "head", esi: 5, source: "fallback", hoursAgo: 6.9, waitMin: 40, stayMin: 25, outcome: "walked_out" },
  { name: "Neura Nettles", location: "central", reason: "Trouble breathing with wheezing", area: "chest", esi: 2, source: "bot", hoursAgo: 6.3, waitMin: 3, stayMin: 88, outcome: "completed", flag: "trouble breathing", feedback: [5, 5, 4] },
  { name: "Dee Plearning", location: "east", reason: "Twisted knee on the stairs", area: "right-knee", esi: 4, source: "bot", hoursAgo: 5.6, waitMin: 19, stayMin: 55, outcome: "completed", feedback: [5, 4, 4] },
  { name: "Groxanne Wells", location: "west", reason: "Urinary pain", area: "pelvis", esi: 4, source: "bot", hoursAgo: 4.8, waitMin: 24, stayMin: 38, outcome: "completed", avsRejected: true },
  { name: "Al Gorithm", location: "central", reason: "Headache and nausea", area: "head", esi: 3, source: "staff", hoursAgo: 4.1, waitMin: 15, stayMin: 70, outcome: "completed", feedback: [4, 4, 4], message: "Can I get something for the nausea while I wait?" },
  { name: "Emma Bedding", location: "east", reason: "Pink eye", area: "face", esi: 5, source: "bot", hoursAgo: 3.5, waitMin: 31, stayMin: 22, outcome: "completed", feedback: [5, 4, 5] },
  { name: "Phil Tuning", location: "central", reason: "Wrist pain after fall", area: "right-wrist", esi: 4, source: "fallback", hoursAgo: 2.9, waitMin: 21, stayMin: 0, outcome: "no_show" },
  { name: "Paige Rank", location: "west", reason: "Stomach pain, lower right", area: "right-lower-abdomen", esi: 3, source: "bot", hoursAgo: 2.2, waitMin: 11, stayMin: 75, outcome: "completed", feedback: [5, 5, 5] },
  { name: "Chet Bott", location: "east", reason: "Cough for a week", area: "chest", esi: 4, source: "bot", hoursAgo: 1.6, waitMin: 26, stayMin: 34, outcome: "completed", feedback: [4, 3, 4] },
];

const DOCTORS: Record<string, [string, string]> = {
  central: ["prov_syn_lee", "prov_syn_patel"],
  east: ["prov_syn_east", "prov_syn_east_injury"],
  west: ["prov_syn_west", "prov_syn_west_pediatric"],
};

const at = (base: Date, minutes: number) => new Date(base.getTime() + minutes * 60000);

/** Old demo names → Grok joke names. Applied to rows already in the database. */
const RENAMES: Record<string, string> = {
  "Alex Rivera": "Grokky Balboa",
  "Jordan Blake": "Ada Byte",
  "Sam Okonkwo": "Rob Ott",
  "Riley Chen": "Holly Lucination",
  "Morgan Lee": "Tensor Flowers",
  "Priya Nair": "Lana Langmodel",
  "Diego Alvarez": "Gene Erative",
  "Hannah Kim": "Max Tokens",
  "Owen Brooks": "Penny Prompt",
  "Lena Fischer": "Cass Cache",
  "Marcus Bell": "Bitsy Grokowski",
  "Aisha Rahman": "Neura Nettles",
  "Tom Becker": "Dee Plearning",
  "Sofia Rossi": "Groxanne Wells",
  "Ethan Clarke": "Al Gorithm",
  "Grace Liu": "Emma Bedding",
  "Jamal Wright": "Phil Tuning",
  "Nora Walsh": "Paige Rank",
  "Ben Ortiz": "Chet Bott",
  "Chris Park": "Rex Groksworth",
  "Dana Ross": "Lotta Latency",
  "Eli Turner": "Tiny Tokens",
  "Fatima Noor": "Gigi Abyte",
  "Gabe Silva": "Mel Grokovich",
  "Hana Ito": "Kat Egorical",
  "Ivan Petrov": "Ivan Overfit",
  "Jade Moore": "Mae Trix",
  "Kofi Mensah": "Lou Pback",
  "Lucia Gomez": "Baby Grok Jr.",
};

export async function renameDemoPatients() {
  let renamed = 0;
  for (const [oldName, newName] of Object.entries(RENAMES)) {
    const result = await prisma.patient.updateMany({ where: { name: { in: [oldName, `${oldName} (synthetic)`] } }, data: { name: newName } });
    renamed += result.count;
  }
  return renamed;
}

export async function loadDemoHistory() {
  const renamed = await renameDemoPatients();
  // Older sample and drill patients were marked as triaged by Grok; they were not.
  await prisma.patient.updateMany({
    where: { OR: [{ id: { startsWith: "pat_hist_" } }, { id: { startsWith: "pat_rush_" } }], esiSource: "bot" },
    data: { esiSource: "fallback" },
  });
  let added = 0;
  const existingDoctors = new Set((await prisma.provider.findMany({ select: { id: true } })).map((row) => row.id));
  for (const [index, visit] of VISITS.entries()) {
    const id = `pat_hist_${String(index + 1).padStart(2, "0")}`;
    if (await prisma.patient.findUnique({ where: { id }, select: { id: true } })) continue;

    const arrived = new Date(Date.now() - visit.hoursAgo * 3600000);
    const called = at(arrived, visit.waitMin);
    const started = at(called, 3);
    const completed = at(arrived, visit.stayMin);
    const name = visit.name;
    const symptoms = `${visit.reason}. Pain ${Math.max(1, 8 - visit.esi)}/10.`;
    const roomName = visit.location === "central" ? "Room 1" : index % 2 ? "Exam 1" : "Exam 2";
    const finished = visit.outcome === "completed";
    const original = visit.source === "staff" ? Math.min(5, visit.esi + 1) : visit.esi;
    const label = esiLabel(visit.esi);
    const doctor = DOCTORS[visit.location][index % 2];
    const providerId = visit.outcome !== "walked_out" && existingDoctors.has(doctor) ? doctor : null;

    const events: { type: string; actor: Actor; occurredAt: Date; payload: Prisma.InputJsonValue }[] = [
      { type: "patient.checked_in", actor: "patient", occurredAt: arrived, payload: { check_in_code: `MAIZE-H${index + 101}`, body_area: visit.area, symptoms } },
      { type: "triage.written", actor: "system", occurredAt: at(arrived, 0.5), payload: { esi_level: original, esi_label: esiLabel(original as 1 | 2 | 3 | 4 | 5), is_diagnosis: false, red_flags: visit.flag ? [visit.flag] : [], escalate: Boolean(visit.flag) } },
      { type: "patient.status_page_updated", actor: "system", occurredAt: at(arrived, 0.6), payload: { status_page_text: `${label}. This is not a diagnosis.` } },
    ];
    if (visit.source === "staff") events.push({ type: "esi.overridden", actor: "staff", occurredAt: at(arrived, 2), payload: { original, new: visit.esi } });
    if (visit.flag) {
      events.push({ type: "patient.escalated", actor: "system", occurredAt: at(arrived, 0.5), payload: { red_flags: [visit.flag], esi_level: visit.esi } });
      events.push({ type: "redflag.acknowledged", actor: "staff", occurredAt: at(arrived, 1.4), payload: { flag: visit.flag, acknowledged_by: "Front desk (synthetic)" } });
    }
    if (visit.outcome === "walked_out") {
      events.push({ type: "patient.left", actor: "staff", occurredAt: at(arrived, visit.waitMin), payload: { left_reason: "walked_out" } });
    } else {
      events.push({ type: "patient.called", actor: "staff", occurredAt: called, payload: { room_name: roomName } });
      if (visit.outcome === "no_show") {
        events.push({ type: "patient.no_show", actor: "system", occurredAt: at(called, 10), payload: { left_reason: "no_show" } });
        events.push({ type: "patient.left", actor: "staff", occurredAt: at(called, 11), payload: { left_reason: "no_show" } });
      } else {
        events.push(
          { type: "visit.started", actor: "staff", occurredAt: started, payload: { room_name: roomName } },
          { type: "visit.completed", actor: "staff", occurredAt: completed, payload: {} },
          { type: "avs.drafted", actor: "system", occurredAt: at(completed, 0.5), payload: { avs_draft: "Synthetic after-visit summary." } },
          { type: "room.cleaning", actor: "system", occurredAt: at(completed, 0.6), payload: { patient_id: id } },
          { type: "room.available", actor: "system", occurredAt: at(completed, 8), payload: { from_status: "cleaning" } },
          { type: "followup.suggested", actor: "system", occurredAt: at(completed, 0.7), payload: {} },
          { type: "task.created", actor: "system", occurredAt: at(completed, 0.7), payload: { task_type: "publish_avs", requires_approval: true } },
          { type: visit.avsRejected ? "task.rejected" : "task.approved", actor: "staff", occurredAt: at(completed, 4), payload: { task_type: "publish_avs" } },
        );
        if (!visit.avsRejected) events.push({ type: "avs.approved", actor: "staff", occurredAt: at(completed, 4), payload: {} });
        if (visit.feedback) {
          const [overall, wait, communication] = visit.feedback;
          events.push({ type: "patient.feedback", actor: "patient", occurredAt: at(completed, 20), payload: { overall, wait, communication } });
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.patient.create({
        data: {
          id,
          locationId: visit.location,
          name,
          age: 22 + ((index * 7) % 50),
          symptoms,
          bodyArea: visit.area,
          bodyView: ["lower-back"].includes(visit.area) ? "back" : "front",
          checkInCode: `MAIZE-H${index + 101}`,
          status: finished ? "completed" : "left",
          leftReason: finished ? null : visit.outcome === "no_show" ? "no_show" : "walked_out",
          providerId,
          esiLevel: visit.esi,
          esiLevelOriginal: original,
          // Sample data is never attributed to Grok: "bot" rows become fallback.
          esiSource: visit.source === "bot" ? "fallback" : visit.source,
          esiLabel: label,
          redFlags: visit.flag ? [visit.flag] : [],
          escalate: Boolean(visit.flag),
          escalateAcknowledgedAt: visit.flag ? at(arrived, 1.4) : null,
          escalateAcknowledgedBy: visit.flag ? "Front desk (synthetic)" : null,
          triageReason: `${label}. This is not a diagnosis.`,
          waitEstimateMin: visit.waitMin + 5,
          statusPageText: finished ? "Your visit is complete. This is not a diagnosis." : "You left the clinic.",
          arrivedAt: arrived,
          createdAt: arrived,
          visit: finished
            ? { create: { avsDraft: "Synthetic after-visit summary.", avsFinal: visit.avsRejected ? null : "Synthetic after-visit summary.", avsApprovedAt: visit.avsRejected ? null : at(completed, 4), avsApprovedBy: visit.avsRejected ? null : "Front desk (synthetic)", completedAt: completed } }
            : { create: {} },
        },
      });
      if (visit.flag) {
        await tx.redFlagAcknowledgement.create({ data: { patientId: id, flag: visit.flag, createdAt: at(arrived, 0.5), acknowledgedAt: at(arrived, 1.4), acknowledgedBy: "Front desk (synthetic)" } });
      }
      if (finished) {
        await tx.task.create({
          data: {
            patientId: id, type: "publish_avs", status: visit.avsRejected ? "rejected" : "approved", requiresApproval: true,
            title: `Publish after-visit summary for ${name}`,
            rationale: "Grok drafted a plain-language summary from the visit notes.",
            recommendedAction: "Review and publish the summary to the patient's visit page.",
            expectedBenefit: "Patient leaves with clear written instructions.",
            payload: {}, createdBy: "system", decidedBy: "Front desk (synthetic)",
            decisionNote: visit.avsRejected ? "Needs the medication list added." : null,
            decidedAt: at(completed, 4), createdAt: at(completed, 0.7),
          },
        });
      }
      if (visit.message) {
        await tx.message.create({ data: { patientId: id, direction: "inbound", channel: "in_app", sender: "patient", status: "sent", body: visit.message, sentAt: at(arrived, 6), createdAt: at(arrived, 6) } });
        await tx.message.create({ data: { patientId: id, direction: "outbound", channel: "in_app", sender: "grok", status: "sent", body: "Thanks. The front desk has your message and a staff member will reply here shortly.", sentAt: at(arrived, 6.01), createdAt: at(arrived, 6.01) } });
        await tx.message.create({ data: { patientId: id, direction: "outbound", channel: "in_app", sender: "staff", status: "sent", body: "Yes, we'll take care of that right away.", sentAt: at(arrived, 9), createdAt: at(arrived, 9) } });
      }
      await tx.event.createMany({
        data: events.map((event, i) => ({ ...event, patientId: id, idempotencyKey: `hist:${id}:${i}:${event.type}` })),
      });
    });
    added += 1;
  }
  return { added, renamed, total: VISITS.length };
}
