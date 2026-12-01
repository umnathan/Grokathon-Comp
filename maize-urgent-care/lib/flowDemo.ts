import { esiLabel } from "@/lib/copy";
import { prisma } from "@/lib/db";

/** Synthetic waiting patients at Maize East, so the flow optimizer has a real queue to reorder. */
const POOL = [
  { name: "Chris Park", reason: "Ankle swollen after a fall", area: "right-ankle", esi: 4, waited: 58, estimate: 30, focus: "injury" },
  { name: "Dana Ross", reason: "Fever and body aches", area: "general", esi: 3, waited: 6, estimate: 25, focus: "general" },
  { name: "Eli Turner", reason: "Toddler with ear pain", area: "head", esi: 4, waited: 22, estimate: 30, focus: "pediatric" },
  { name: "Fatima Noor", reason: "Cut finger, bleeding stopped", area: "left-hand", esi: 5, waited: 71, estimate: 40, focus: "injury" },
  { name: "Gabe Silva", reason: "Abdominal pain since lunch", area: "upper-abdomen", esi: 3, waited: 14, estimate: 25, focus: "general" },
  { name: "Hana Ito", reason: "Child with a rash and fever", area: "chest", esi: 3, waited: 31, estimate: 25, focus: "pediatric" },
  { name: "Ivan Petrov", reason: "Wrist pain after biking", area: "left-wrist", esi: 4, waited: 9, estimate: 30, focus: "injury" },
  { name: "Jade Moore", reason: "Sinus pressure for a week", area: "face", esi: 5, waited: 47, estimate: 40, focus: "general" },
  { name: "Kofi Mensah", reason: "Back strain lifting a couch", area: "lower-back", esi: 4, waited: 36, estimate: 30, focus: "injury" },
  { name: "Lucia Gomez", reason: "Infant with a cough", area: "chest", esi: 3, waited: 3, estimate: 25, focus: "pediatric" },
] as const;

export async function runRushHour() {
  const stamp = Date.now().toString(36);
  const created: string[] = [];
  const offset = (await prisma.patient.count({ where: { id: { startsWith: "pat_rush_" } } })) % POOL.length;
  const rush = Array.from({ length: 5 }, (_, i) => POOL[(offset + i) % POOL.length]);
  for (const [index, row] of rush.entries()) {
    const id = `pat_rush_${stamp}_${index}`;
    const arrivedAt = new Date(Date.now() - row.waited * 60000);
    const label = esiLabel(row.esi);
    await prisma.patient.create({
      data: {
        id,
        locationId: "east",
        name: `${row.name} (synthetic)`,
        age: 20 + index * 9,
        symptoms: `${row.reason}. Pain ${8 - row.esi}/10.`,
        bodyArea: row.area,
        bodyView: "front",
        checkInCode: `MAIZE-R${stamp.slice(-3).toUpperCase()}${index}`,
        status: "waiting",
        esiLevel: row.esi,
        esiLevelOriginal: row.esi,
        esiSource: "bot",
        esiLabel: label,
        careFocus: row.focus,
        redFlags: [],
        triageReason: `${label}. Queue as ESI ${row.esi}. This is not a diagnosis.`,
        waitEstimateMin: row.estimate,
        statusPageText: `${label}. This is not a diagnosis. If this is an emergency call 911.`,
        arrivedAt,
        createdAt: arrivedAt,
        visit: { create: {} },
        events: {
          create: [
            { type: "patient.checked_in", actor: "patient", occurredAt: arrivedAt, idempotencyKey: `rush:${id}:in`, payload: { body_area: row.area } },
            { type: "triage.written", actor: "grok_comp_bot_1", occurredAt: new Date(arrivedAt.getTime() + 30000), idempotencyKey: `rush:${id}:triage`, payload: { esi_level: row.esi, red_flags: [] } },
          ],
        },
      },
    });
    created.push(id);
  }
  return {
    created: created.length,
    issue: "Rush hour at Maize East: five more patients are waiting",
    why_it_matters: "Some have waited past their quoted estimate. First-come order would leave them waiting longer and ignore which doctor fits each visit.",
    recommended_action: "Follow the Flow plan on the board: the optimizer ranks by urgency plus time waited and matches each patient to the right doctor.",
    expected_benefit: "Lower average wait than first-come, with the reasoning shown for every call.",
  };
}
