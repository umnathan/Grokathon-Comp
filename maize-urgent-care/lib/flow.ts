/**
 * Real-time patient flow optimizer.
 *
 * The math decides; Grok explains. Every few seconds we:
 *   1. score each waiting patient (urgency + time waited + broken promises),
 *   2. search call orders: each candidate order is simulated forward (which
 *      doctor and room, and when) and costed by urgency-weighted wait plus
 *      penalties for breaking quoted estimates; the cheapest order wins
 *      (every order when ≤ 8 patients, local search above that),
 *   3. read each patient's predicted start time (their live ETA),
 *   4. cost plain first-come order the same way to show the gain.
 *
 * Safety rules are hard constraints, never weights: ESI 1–2 always go first
 * (by ESI, then arrival) and unacknowledged red flags are pinned until staff
 * acknowledge them. Aging only reorders ESI 3–5. A clinic has ~20 patients
 * and a few doctors, so this runs in well under a millisecond.
 */
import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { MAIZE_LOCATIONS, findMaizeLocation, type LocationId } from "@/lib/locations";
import { asStringArray, unacknowledgedFlags } from "@/lib/staff/boardOrder";
import { requiredCareFocus } from "@/lib/careFocus";

/** Staff-facing names: drop the "(synthetic)" label the demo data carries. */
function displayName(name: string) {
  return name.replace(/\s*\(synthetic\)/i, "").trim();
}

/* ------------------------------------------------------------ Policy */

export const POLICY = {
  esiWeight: { 3: 60, 4: 35, 5: 20 } as Record<number, number>,
  agingPerMinute: 0.5,
  overduePenalty: 15,
  roomTurnoverMinutes: 5,
  defaultVisitMinutes: { 1: 60, 2: 50, 3: 40, 4: 25, 5: 20 } as Record<number, number>,
  balanceThresholdMinutes: 15,
  promisePenalty: 1.5,
  starvationPenalty: 6,
  exhaustiveLimit: 8,
};

/* ------------------------------------------------------------- Types */

type WaitingPatient = {
  id: string;
  name: string;
  esi: number;
  waitedMin: number;
  estimateMin: number | null;
  focus: string;
  openFlags: string[];
  phantom?: boolean;
};
type Doctor = { id: string; name: string; focuses: string[]; freeAt: number; status: string };
type Room = { id: string; name: string; freeAt: number };

export type ScoreBreakdown = { urgency: number; waited: number; overdue: number; total: number; hardPriority: boolean };

export type PlannedCall = {
  patientId: string;
  name: string;
  esi: number;
  waitedMin: number;
  estimateMin: number | null;
  etaMin: number;
  doctorId: string;
  doctorName: string;
  roomId: string;
  roomName: string;
  score: ScoreBreakdown;
  blockedByFlag: boolean;
};

/** One step of the optimizer's real work on a re-plan, shown to staff so they can check it. */
export type TraceStep = {
  ms: number;
  kind: "read" | "rule" | "search" | "improve" | "compare" | "decide" | "check";
  text: string;
  data?: Record<string, unknown>;
};

export type ClinicFlow = {
  locationId: LocationId;
  name: string;
  doctorsOnDuty: number;
  roomsInService: number;
  waitingCount: number;
  waitingForMatchingDoctor: number;
  order: PlannedCall[];
  next: (PlannedCall & { callableNow: boolean; holdReason: string | null; reasons: string[]; runnerUp: { name: string; score: number; why: string } | null }) | null;
  predicted: { avgWaitMin: number | null; firstComeAvgWaitMin: number | null; savedMin: number | null; weightedSavedPct: number | null };
  search: SearchStats;
  trace: TraceStep[];
  newArrivalWaitMin: number | null;
  summary: string;
  signature: string;
};

export type FlowPlan = {
  generatedAt: string;
  policy: typeof POLICY;
  clinics: ClinicFlow[];
  suggestions: { from: LocationId; to: LocationId; fromName: string; toName: string; minutesSaved: number; text: string }[];
};

/* ----------------------------------------------------------- Scoring */

export function scorePatient(p: Pick<WaitingPatient, "esi" | "waitedMin" | "estimateMin">, atMin = 0): ScoreBreakdown {
  const waited = p.waitedMin + atMin;
  if (p.esi <= 2) {
    // Hard priority band: always above any ESI 3–5 score.
    return { urgency: 1000 - p.esi * 100, waited: 0, overdue: 0, total: 1000 - p.esi * 100 + waited / 1000, hardPriority: true };
  }
  const urgency = POLICY.esiWeight[p.esi] ?? 20;
  const aging = Math.round(POLICY.agingPerMinute * waited * 10) / 10;
  const overdue = p.estimateMin != null && waited > p.estimateMin ? POLICY.overduePenalty : 0;
  return { urgency, waited: aging, overdue, total: Math.round((urgency + aging + overdue) * 10) / 10, hardPriority: false };
}

/* -------------------------------------------------------- Simulation */

/**
 * List scheduling: patients are called in the given order. Each goes to the
 * matching physician who can finish them soonest and the earliest free room.
 */
function matchesFocus(doctor: Doctor, patient: WaitingPatient) {
  const focus = requiredCareFocus(patient.focus);
  return focus !== null && doctor.focuses.includes(focus);
}

function schedule(order: WaitingPatient[], doctorsIn: Doctor[], roomsIn: Room[], visitMinutes: (esi: number) => number): PlannedCall[] {
  const doctors = doctorsIn.map((d) => ({ ...d }));
  const rooms = roomsIn.map((r) => ({ ...r }));
  const calls: PlannedCall[] = [];
  if (!doctors.length || !rooms.length) return calls;
  for (const patient of order) {
    const room = rooms.reduce((a, b) => (b.freeAt < a.freeAt ? b : a));
    let best: { doctor: Doctor; start: number; end: number } | null = null;
    for (const doctor of doctors) {
      if (!matchesFocus(doctor, patient)) continue;
      const start = Math.max(doctor.freeAt, room.freeAt);
      const end = start + visitMinutes(patient.esi);
      if (!best || end < best.end || (end === best.end && start < best.start)) best = { doctor, start, end };
    }
    if (!best) continue;
    calls.push({
      patientId: patient.id,
      name: patient.name,
      esi: patient.esi,
      waitedMin: patient.waitedMin,
      estimateMin: patient.estimateMin,
      etaMin: Math.ceil(best.start),
      doctorId: best.doctor.id,
      doctorName: best.doctor.name,
      roomId: room.id,
      roomName: room.name,
      score: scorePatient(patient, best.start),
      blockedByFlag: patient.openFlags.length > 0,
    });
    best.doctor.freeAt = best.end;
    room.freeAt = best.end + POLICY.roomTurnoverMinutes;
  }
  return calls;
}

/** Wait weight by urgency: a minute of an ESI 3 waiting costs more than an ESI 5's. */
const WAIT_WEIGHT: Record<number, number> = { 1: 5, 2: 4, 3: 2, 4: 1.3, 5: 1 };

/**
 * What the optimizer minimizes: urgency-weighted total wait, plus a penalty
 * for every minute past the estimate we quoted, and a steep one past double it
 * (so no one is starved to make the average look better).
 */
function objective(calls: PlannedCall[], byId: Map<string, WaitingPatient>): number {
  let total = 0;
  for (const call of calls) {
    const patient = byId.get(call.patientId)!;
    const wait = patient.waitedMin + call.etaMin;
    total += (WAIT_WEIGHT[patient.esi] ?? 1) * wait;
    const quoted = patient.estimateMin ?? 30;
    total += POLICY.promisePenalty * Math.max(0, wait - quoted);
    total += POLICY.starvationPenalty * Math.max(0, wait - 2 * quoted);
  }
  return total;
}

function* permutations<T>(items: T[]): Generator<T[]> {
  if (items.length <= 1) { yield items; return; }
  for (let i = 0; i < items.length; i += 1) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permutations(rest)) yield [items[i], ...tail];
  }
}

export type SearchStats = { method: "exhaustive" | "local_search" | "trivial"; plansEvaluated: number; flexiblePatients: number; lockedPatients: number; ms: number };

function lockedPriority(waiting: WaitingPatient[]) {
  return waiting
    .filter((patient) => patient.openFlags.length > 0 || patient.esi <= 2)
    .sort((a, b) => Number(b.openFlags.length > 0) - Number(a.openFlags.length > 0) || a.esi - b.esi || b.waitedMin - a.waitedMin);
}

/**
 * Finds the call order with the lowest objective. Safety-locked patients
 * (unacknowledged red flags, ESI 1–2) stay first in safety order; only ESI 3–5
 * are reordered. ≤ 8 flexible patients: every order is tried (exact best).
 * More: several starting orders, each improved by moving one patient at a time
 * until no move helps.
 */
const first = (name: string) => name.split(" ")[0];
const orderText = (seq: WaitingPatient[]) =>
  seq.slice(0, 4).map((p) => first(p.name)).join(" → ") + (seq.length > 4 ? ` → +${seq.length - 4} more` : "");

function optimize(waiting: WaitingPatient[], doctors: Doctor[], rooms: Room[], visitMinutes: (esi: number) => number, trace?: (kind: TraceStep["kind"], text: string, data?: Record<string, unknown>) => void) {
  const started = Date.now();
  const byId = new Map(waiting.map((p) => [p.id, p]));
  const locked = lockedPriority(waiting);
  const flexible = waiting.filter((p) => !locked.includes(p));
  let evaluated = 0;
  const cost = (seq: WaitingPatient[]) => {
    evaluated += 1;
    return objective(schedule([...locked, ...seq], doctors, rooms, visitMinutes), byId);
  };

  if (trace) {
    if (!locked.length) trace("rule", "Safety rules: no red flags or ESI 1–2 patients waiting, so nobody is locked in place.");
    for (const p of locked) {
      trace("rule", p.openFlags.length
        ? `Locked ${p.name} first: unacknowledged red flag (${p.openFlags.join(", ")}). Nobody behind them can be called until staff acknowledge it.`
        : `Locked ${p.name} near the front: ESI ${p.esi} is always called before ESI 3–5.`, { patient: p.name, esi: p.esi, redFlags: p.openFlags });
    }
  }

  // Start from arrival order (longest wait first), the same order first-come uses.
  let best = [...flexible].sort((a, b) => b.waitedMin - a.waitedMin);
  let bestCost = cost(best);
  let method: SearchStats["method"] = flexible.length <= 1 ? "trivial" : "exhaustive";
  if (trace && flexible.length) trace("search", `Arrival order (${orderText(best)}) costs ${Math.round(bestCost)} weighted min. That's the baseline to beat.`, { order: best.map((p) => p.name), cost: Math.round(bestCost) });

  if (flexible.length > 1 && flexible.length <= POLICY.exhaustiveLimit) {
    const total = Array.from({ length: flexible.length }, (_, i) => i + 1).reduce((a, b) => a * b, 1);
    trace?.("search", `${flexible.length} patients can be reordered, so I'm trying all ${total.toLocaleString()} possible call orders.`);
    let shown = 0;
    for (const seq of permutations(flexible)) {
      const c = cost(seq);
      if (c < bestCost - 1e-9) {
        if (trace && shown < 5) { trace("improve", `Better order found: ${orderText(seq)} costs ${Math.round(c)} (was ${Math.round(bestCost)}).`, { order: seq.map((p) => p.name), cost: Math.round(c) }); shown += 1; }
        bestCost = c; best = seq;
      }
    }
    trace?.("search", `Best of all ${total.toLocaleString()} orders: ${orderText(best)} at ${Math.round(bestCost)} weighted min.`, { order: best.map((p) => p.name), cost: Math.round(bestCost) });
  } else if (flexible.length > POLICY.exhaustiveLimit) {
    method = "local_search";
    const orders = Array.from({ length: flexible.length }, (_, i) => i + 1).reduce((a, b) => a * b, 1);
    trace?.("search", `${flexible.length} patients is too many to try every order (${(orders / 1e6).toFixed(1)} million), so I'm starting from 4 sensible orders and improving each one move at a time.`);
    const seeds = [
      [...flexible].sort((a, b) => scorePatient(b).total - scorePatient(a).total),
      [...flexible].sort((a, b) => b.waitedMin - a.waitedMin),
      [...flexible].sort((a, b) => visitMinutes(a.esi) - visitMinutes(b.esi) || b.waitedMin - a.waitedMin),
      [...flexible].sort((a, b) => a.esi - b.esi || b.waitedMin - a.waitedMin),
    ];
    const seedNames = ["highest priority score first", "longest wait first", "quickest visit first", "most urgent ESI first"];
    let winner = -1;
    for (const [seedIndex, seed] of seeds.entries()) {
      let shownMoves = 0;
      let moves = 0;
      let current = seed;
      let currentCost = cost(current);
      trace?.("search", `Start ${seedIndex + 1}, "${seedNames[seedIndex]}": ${orderText(seed)} costs ${Math.round(currentCost)}.`, { order: seed.map((p) => p.name), cost: Math.round(currentCost) });
      for (let pass = 0; pass < 40; pass += 1) {
        let improved = false;
        for (let i = 0; i < current.length; i += 1) {
          for (let j = 0; j < current.length; j += 1) {
            if (i === j) continue;
            const next = [...current];
            const [moved] = next.splice(i, 1);
            next.splice(j, 0, moved);
            const c = cost(next);
            if (c < currentCost - 1e-9) {
              moves += 1;
              if (trace && shownMoves < 3) { trace("improve", `Moving ${first(moved.name)} ${j < i ? "earlier" : "later"} lowers the cost ${Math.round(currentCost)} → ${Math.round(c)}.`, { moved: moved.name, from: i + 1, to: j + 1, cost: Math.round(c) }); shownMoves += 1; }
              current = next; currentCost = c; improved = true;
            }
          }
        }
        if (!improved) break;
      }
      trace?.("improve", `Start ${seedIndex + 1} settled at ${Math.round(currentCost)} after ${moves} move${moves === 1 ? "" : "s"}${currentCost < bestCost ? ", the best so far" : ""}.`, { start: seedNames[seedIndex], finalCost: Math.round(currentCost), moves });
      if (currentCost < bestCost) { best = current; bestCost = currentCost; winner = seedIndex; }
    }
    if (trace) trace("search", winner >= 0 ? `Winner: start ${winner + 1} ("${seedNames[winner]}") after improvement, ${orderText(best)}.` : "No starting order beat arrival order.");
  }

  const calls = schedule([...locked, ...best], doctors, rooms, visitMinutes);
  return {
    calls,
    cost: bestCost,
    byId,
    locked,
    flexibleOrder: best,
    stats: { method, plansEvaluated: evaluated, flexiblePatients: flexible.length, lockedPatients: locked.length, ms: Date.now() - started } as SearchStats,
    costOf: (seq: WaitingPatient[]) => objective(schedule([...locked, ...seq], doctors, rooms, visitMinutes), byId),
  };
}

function firstComeOrder(waiting: WaitingPatient[]) {
  const locked = lockedPriority(waiting);
  return [...locked, ...waiting.filter((patient) => !locked.includes(patient)).sort((a, b) => b.waitedMin - a.waitedMin)];
}

function averages(calls: PlannedCall[]) {
  const real = calls.filter((c) => c.patientId !== "phantom");
  if (!real.length) return null;
  return Math.round(real.reduce((sum, c) => sum + c.waitedMin + c.etaMin, 0) / real.length);
}

/* ------------------------------------------------------- Explanation */

function minutes(value: number) {
  if (value < 60) return `${Math.max(0, Math.round(value))} min`;
  const h = Math.floor(value / 60);
  const m = Math.round(value % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

function explain(
  next: PlannedCall,
  result: ReturnType<typeof optimize>,
) {
  const reasons: string[] = [];
  const s = next.score;
  const { stats } = result;
  if (next.blockedByFlag) reasons.push("Has an unacknowledged red flag, so it stays first until staff acknowledge it.");
  if (s.hardPriority) reasons.push(`ESI ${next.esi} is in the safety band: always called before ESI 3–5, whatever the wait.`);
  if (stats.flexiblePatients > 1) {
    reasons.push(stats.method === "exhaustive"
      ? `Compared all ${stats.plansEvaluated.toLocaleString()} possible call orders for the ${stats.flexiblePatients} ESI 3–5 patients and picked the one with the lowest urgency-weighted wait.`
      : `Searched ${stats.plansEvaluated.toLocaleString()} call orders (4 starting plans, improved one move at a time) for ${stats.flexiblePatients} ESI 3–5 patients.`);
  }
  if (!s.hardPriority) {
    const quoted = next.estimateMin;
    reasons.push(quoted != null && next.waitedMin > quoted
      ? `Has waited ${minutes(next.waitedMin)}, past the ${quoted} min we quoted, so it moves up.`
      : `ESI ${next.esi}, waiting ${minutes(next.waitedMin)}${quoted != null ? ` (quoted ${quoted} min)` : ""}; calling now keeps the whole line shortest.`);
  }
  reasons.push(`${next.doctorName} matches this patient's care focus.`);
  reasons.push(`${next.roomName} is the earliest room to be ready.`);

  // Counterfactual: what if the runner-up were called first instead?
  let runnerUp: { name: string; score: number; why: string } | null = null;
  const order = result.flexibleOrder;
  const idx = order.findIndex((p) => p.id === next.patientId);
  if (idx === 0 && order.length > 1) {
    const swapped = [order[1], order[0], ...order.slice(2)];
    const delta = result.costOf(swapped) - result.cost;
    const other = order[1];
    const extra = Math.max(1, Math.round(delta / WAIT_WEIGHT[3]));
    runnerUp = {
      name: other.name,
      score: scorePatient(other).total,
      why: delta > 0.5
        ? `calling ${other.name.split(" ")[0]} first instead would add about ${extra} min of total waiting across the clinic`
        : "calling them first is about equal; the tie goes to the longer wait",
    };
  } else if (result.locked.length > 1 || (result.locked.length === 1 && order.length)) {
    const other = result.calls[1];
    if (other) runnerUp = { name: other.name, score: other.score.total, why: other.blockedByFlag ? "waiting on a red-flag acknowledgement" : `ESI ${other.esi} can't go ahead of an ESI ${next.esi}` };
  }
  return { reasons, runnerUp };
}

/* ------------------------------------------------------------- Loader */

async function visitMinutesByEsi() {
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const rows = await prisma.event.findMany({
    where: { type: { in: ["visit.started", "visit.completed"] }, occurredAt: { gte: since } },
    select: { type: true, occurredAt: true, patient: { select: { id: true, esiLevel: true } } },
  });
  const started = new Map<string, Date>();
  const byEsi = new Map<number, number[]>();
  for (const row of rows.filter((r) => r.type === "visit.started")) if (row.patient) started.set(row.patient.id, row.occurredAt);
  for (const row of rows.filter((r) => r.type === "visit.completed")) {
    const start = row.patient && started.get(row.patient.id);
    if (!row.patient?.esiLevel || !start) continue;
    const minutes = (row.occurredAt.getTime() - start.getTime()) / 60000;
    if (minutes > 2 && minutes < 240) byEsi.set(row.patient.esiLevel, [...(byEsi.get(row.patient.esiLevel) ?? []), minutes]);
  }
  const medians: Record<number, number> = {};
  for (const esi of [1, 2, 3, 4, 5]) {
    const values = (byEsi.get(esi) ?? []).sort((a, b) => a - b);
    medians[esi] = values.length >= 2 ? Math.round(values[Math.floor(values.length / 2)]) : POLICY.defaultVisitMinutes[esi];
  }
  return (esi: number) => medians[esi] ?? 30;
}

export async function computeFlowPlan(onlyLocation?: LocationId): Promise<FlowPlan> {
  const now = Date.now();
  const locations = MAIZE_LOCATIONS.filter((l) => !onlyLocation || l.id === onlyLocation);
  const [patients, providers, rooms, visitMinutes] = await Promise.all([
    prisma.patient.findMany({
      where: { status: { in: ["waiting", "escalated"] }, ...(onlyLocation ? { locationId: onlyLocation } : {}) },
      select: { id: true, name: true, locationId: true, esiLevel: true, arrivedAt: true, waitEstimateMin: true, careFocus: true, redFlags: true, redFlagAcks: { select: { flag: true, acknowledgedAt: true } } },
    }),
    prisma.provider.findMany({
      where: { role: "physician", status: { not: "off" }, ...(onlyLocation ? { locationId: onlyLocation } : {}) },
      select: {
        id: true, name: true, locationId: true, status: true, careFocuses: true, expectedBackAt: true, lateMinutes: true,
        patients: { where: { status: { in: ["called", "in_progress"] } }, select: { esiLevel: true, events: { where: { type: { in: ["patient.called", "visit.started"] } }, select: { occurredAt: true }, orderBy: { occurredAt: "asc" }, take: 1 } } },
      },
    }),
    prisma.room.findMany({
      where: { status: { not: "down" }, ...(onlyLocation ? { locationId: onlyLocation } : {}) },
      select: { id: true, name: true, locationId: true, status: true, updatedAt: true, patients: { where: { status: { in: ["called", "in_progress"] } }, select: { esiLevel: true, events: { where: { type: "patient.called" }, select: { occurredAt: true }, take: 1 } } } },
    }),
    visitMinutesByEsi(),
  ]);

  const remainingFor = (esi: number | null, since: Date | undefined) => {
    const total = visitMinutes(esi ?? 3);
    const elapsed = since ? (now - since.getTime()) / 60000 : 0;
    return Math.max(3, total - elapsed);
  };

  const clinics: ClinicFlow[] = locations.map((location) => {
    const waiting: WaitingPatient[] = patients.filter((p) => p.locationId === location.id).map((p) => ({
      id: p.id,
      name: displayName(p.name),
      esi: p.esiLevel ?? 3,
      waitedMin: Math.max(0, Math.round((now - p.arrivedAt.getTime()) / 60000)),
      estimateMin: p.waitEstimateMin,
      focus: p.careFocus ?? "general",
      openFlags: unacknowledgedFlags(asStringArray(p.redFlags), p.redFlagAcks),
    }));
    const doctors: Doctor[] = providers.filter((d) => d.locationId === location.id).map((d) => {
      const current = d.patients[0];
      const freeAt = d.status === "available" ? 0
        : d.status === "late" ? Math.max(1, d.expectedBackAt ? (d.expectedBackAt.getTime() - now) / 60000 : d.lateMinutes ?? 30)
        : current ? remainingFor(current.esiLevel, current.events[0]?.occurredAt) : 15;
      return { id: d.id, name: displayName(d.name), focuses: d.careFocuses, freeAt, status: d.status };
    });
    const clinicRooms: Room[] = rooms.filter((r) => r.locationId === location.id).map((r) => {
      const occupant = r.patients[0];
      const freeAt = r.status === "available" ? 0
        : r.status === "cleaning" ? Math.max(1, POLICY.roomTurnoverMinutes - (now - r.updatedAt.getTime()) / 60000)
        : occupant ? remainingFor(occupant.esiLevel, occupant.events[0]?.occurredAt) + POLICY.roomTurnoverMinutes : 20;
      return { id: r.id, name: r.name, freeAt };
    });

    const traceStart = performance.now();
    const trace: TraceStep[] = [];
    const log = (kind: TraceStep["kind"], text: string, data?: Record<string, unknown>) =>
      trace.push({ ms: Math.round((performance.now() - traceStart) * 10) / 10, kind, text, ...(data ? { data } : {}) });
    const freeText = (minutes: number) => (minutes <= 0 ? "free now" : `free in ~${Math.round(minutes)} min`);
    log("read", `Read ${location.name.en}: ${waiting.length} waiting, ${doctors.length} doctor${doctors.length === 1 ? "" : "s"} on duty, ${clinicRooms.length} room${clinicRooms.length === 1 ? "" : "s"} in service.`, {
      waiting: waiting.map((p) => ({ name: p.name, esi: p.esi, waitedMin: p.waitedMin, quotedMin: p.estimateMin, focus: p.focus, redFlags: p.openFlags })),
    });
    if (doctors.length) log("read", `Doctors: ${doctors.map((d) => `${d.name} (${d.focuses.join(" + ")}, ${freeText(d.freeAt)})`).join("; ")}.`, { doctors: doctors.map((d) => ({ name: d.name, focuses: d.focuses, freeInMin: Math.round(d.freeAt) })) });
    if (clinicRooms.length) log("read", `Rooms: ${clinicRooms.map((r) => `${r.name} ${freeText(r.freeAt)}`).join("; ")}.`, { rooms: clinicRooms.map((r) => ({ name: r.name, freeInMin: Math.round(r.freeAt) })) });
    if (waiting.length) log("read", `Typical visit length from the last 7 days: ${[...new Set(waiting.map((p) => p.esi))].sort().map((e) => `ESI ${e} ${visitMinutes(e)} min`).join(", ")}.`);

    const unmatched = new Set(waiting.filter((patient) => !doctors.some((doctor) => matchesFocus(doctor, patient))).map((patient) => patient.id));
    const priority = lockedPriority(waiting);
    const blockingIndex = priority.findIndex((patient) => unmatched.has(patient.id));
    const eligible = blockingIndex < 0 ? waiting.filter((patient) => !unmatched.has(patient.id)) : priority.slice(0, blockingIndex);
    if (unmatched.size) {
      const names = waiting.filter((p) => unmatched.has(p.id)).map((p) => `${p.name} (${p.focus})`).join(", ");
      log("rule", blockingIndex >= 0
        ? `No doctor on duty covers ${names}. One of them is ahead in safety order, so I only plan the ${eligible.length} patient${eligible.length === 1 ? "" : "s"} ahead of them.`
        : `No doctor on duty covers ${names}, so they wait for a matching doctor and are left out of this plan.`, { unmatched: [...unmatched] });
    }
    const result = optimize(eligible, doctors, clinicRooms, visitMinutes, eligible.length ? log : undefined);
    const firstComeCalls = schedule(firstComeOrder(eligible), doctors, clinicRooms, visitMinutes);
    const arrival = { id: "phantom", name: "New arrival", esi: 4, waitedMin: 0, estimateMin: 30, focus: "general", openFlags: [] };
    const phantomCalls = blockingIndex < 0 && doctors.some((doctor) => matchesFocus(doctor, arrival))
      ? optimize([...eligible, arrival], doctors, clinicRooms, visitMinutes).calls
      : [];
    const avg = averages(result.calls);
    const firstComeAvg = averages(firstComeCalls);
    const firstComeCost = objective(firstComeCalls, result.byId);

    const first = result.calls[0] ?? null;
    const roomReady = first && clinicRooms.some((room) => room.id === first.roomId && room.freeAt === 0);
    const doctorReady = first && doctors.some((doctor) => doctor.id === first.doctorId && doctor.status === "available");
    const holdReason = first?.blockedByFlag ? "Acknowledge the red flag first"
      : !roomReady && !doctorReady ? "Waiting for a room and a matching doctor"
      : !roomReady ? "Waiting for a room" : !doctorReady ? "Waiting for a matching doctor" : null;
    const next = first
      ? { ...first, callableNow: holdReason === null, holdReason, ...explain(first, result) }
      : null;

    const savedMin = avg != null && firstComeAvg != null ? firstComeAvg - avg : null;
    if (waiting.length && doctors.length && clinicRooms.length) {
      log("compare", `Searched ${result.stats.plansEvaluated.toLocaleString()} plans in ${result.stats.ms} ms. Best plan costs ${Math.round(result.cost)} weighted min vs ${Math.round(firstComeCost)} for first-come (average wait ${avg} vs ${firstComeAvg} min).`, { plansEvaluated: result.stats.plansEvaluated, bestCost: Math.round(result.cost), firstComeCost: Math.round(firstComeCost), avgWaitMin: avg, firstComeAvgWaitMin: firstComeAvg });
    }
    if (next) {
      log("decide", `Decision: call ${next.name} to ${next.roomName} with ${next.doctorName}${next.etaMin ? ` in ~${next.etaMin} min` : " now"}.`, { patient: next.name, room: next.roomName, doctor: next.doctorName, etaMin: next.etaMin });
      for (const reason of next.reasons.filter((r) => !r.startsWith("Compared all") && !r.startsWith("Searched"))) log("decide", reason);
      if (next.runnerUp) log("decide", `Runner-up ${next.runnerUp.name}: ${next.runnerUp.why}.`);
      const skippedUrgent = waiting.some((p) => p.id !== next.patientId && p.esi <= 2 && p.esi < next.esi);
      log("check", `Safety check: ${skippedUrgent ? "FAILED, an ESI 1–2 patient would be skipped" : "no ESI 1–2 patient skipped"}; ${next.blockedByFlag ? "waiting on a red-flag acknowledgement" : "no unacknowledged red flag ahead"}; the server re-checks both when staff click Call.`);
    } else if (!waiting.length) {
      log("decide", "Nobody is waiting, so there's nothing to plan. A walk-in would be seen right away.");
    }
    const weightedSavedPct = firstComeCost > 0 && waiting.length ? Math.round(((firstComeCost - result.cost) / firstComeCost) * 100) : null;
    const summary = !waiting.length
      ? `No one is waiting at ${location.name.en}.`
      : !doctors.length || !clinicRooms.length
        ? `${location.name.en} has ${waiting.length} waiting but ${!doctors.length ? "no doctor on duty" : "no room in service"}.`
        : !next ? (priority[blockingIndex]?.openFlags.length ? "Acknowledge the red flag first. Waiting for a matching doctor." : "Waiting for a matching doctor.")
        : `Next: ${next.name} → ${next.roomName} with ${next.doctorName}${next.holdReason ? ` · ${next.holdReason.toLowerCase()}` : " now"}. ${
            weightedSavedPct && weightedSavedPct > 0
              ? `Best of ${result.stats.plansEvaluated.toLocaleString()} plans: ${weightedSavedPct}% less weighted waiting than first-come${savedMin && savedMin > 0 ? ` (~${savedMin} min lower average wait)` : ""}.`
              : result.stats.flexiblePatients > 1 ? `Checked ${result.stats.plansEvaluated.toLocaleString()} plans; first-come order is already the best here.` : "Nothing to reorder yet."
          }`;

    return {
      locationId: location.id,
      name: location.name.en,
      doctorsOnDuty: doctors.length,
      roomsInService: clinicRooms.length,
      waitingCount: waiting.length,
      waitingForMatchingDoctor: unmatched.size,
      order: result.calls,
      next,
      predicted: { avgWaitMin: avg, firstComeAvgWaitMin: firstComeAvg, savedMin, weightedSavedPct },
      search: result.stats,
      trace,
      newArrivalWaitMin: phantomCalls.find((c) => c.patientId === "phantom")?.etaMin ?? null,
      summary,
      signature: next ? `${next.patientId}:${next.roomId}:${next.doctorId}` : waiting.length ? "waiting-for-capacity" : "idle",
    };
  });

  const suggestions: FlowPlan["suggestions"] = [];
  for (const from of clinics) {
    if (from.newArrivalWaitMin == null) continue;
    const better = clinics
      .filter((c) => c.locationId !== from.locationId && c.newArrivalWaitMin != null && from.newArrivalWaitMin! - c.newArrivalWaitMin! >= POLICY.balanceThresholdMinutes)
      .sort((a, b) => a.newArrivalWaitMin! - b.newArrivalWaitMin!)[0];
    if (better) {
      const minutesSaved = from.newArrivalWaitMin - better.newArrivalWaitMin!;
      suggestions.push({
        from: from.locationId, to: better.locationId, fromName: from.name, toName: better.name, minutesSaved,
        text: `New ESI 4–5 arrivals at ${from.name} would wait ~${from.newArrivalWaitMin} min; ${better.name} is ~${better.newArrivalWaitMin} min. Offer ${better.name} to walk-ins with minor issues.`,
      });
    }
  }

  return { generatedAt: new Date(now).toISOString(), policy: POLICY, clinics, suggestions };
}

/** Patient-facing: live minutes until this patient is likely called. */
export async function patientEta(patientId: string, locationId: string): Promise<number | null> {
  const location = findMaizeLocation(locationId);
  if (!location) return null;
  const plan = await computeFlowPlan(location.id);
  return plan.clinics[0]?.order.find((call) => call.patientId === patientId)?.etaMin ?? null;
}

/**
 * Writes a `flow.plan_updated` event when a clinic's next call changes, so the
 * audit log shows each re-plan and why. Staff reads trigger this; no timer.
 */
export async function recordPlanChanges(plan: FlowPlan) {
  for (const clinic of plan.clinics) {
    const last = await prisma.event.findFirst({
      where: { type: "flow.plan_updated", payload: { path: ["location_id"], equals: clinic.locationId } },
      orderBy: { occurredAt: "desc" },
      select: { payload: true },
    });
    const previous = last?.payload && typeof last.payload === "object" ? (last.payload as Record<string, unknown>).signature : null;
    if (previous === clinic.signature) continue;
    if (!last && clinic.signature === "idle") continue;
    const minute = Math.floor(Date.now() / 60000);
    await appendEvent({
      type: "flow.plan_updated",
      actor: "system",
      patientId: clinic.next?.patientId ?? null,
      idempotencyKey: `flow.plan_updated:${clinic.locationId}:${clinic.signature}:${minute}`,
      payload: {
        location_id: clinic.locationId,
        signature: clinic.signature,
        summary: clinic.summary,
        reasons: clinic.next?.reasons ?? [],
        saved_min: clinic.predicted.savedMin,
      },
    });
  }
}
