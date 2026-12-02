"use client";

import { BODY_PARTS } from "@/components/BodyMap";

/* ------------------------------------------------------------------ ESI */

const ESI_TONE: Record<number, { badge: string; border: string; label: string }> = {
  1: { badge: "bg-red-700 text-white", border: "border-l-red-700", label: "Immediate" },
  2: { badge: "bg-orange-600 text-white", border: "border-l-orange-600", label: "Very soon" },
  3: { badge: "bg-amber-400 text-[#00274c]", border: "border-l-amber-400", label: "Soon" },
  4: { badge: "bg-emerald-600 text-white", border: "border-l-emerald-600", label: "Seat" },
  5: { badge: "bg-sky-700 text-white", border: "border-l-sky-700", label: "Standard" },
};

export function esiBorder(level: number | null): string {
  return level ? ESI_TONE[level]?.border ?? "border-l-slate-300" : "border-l-slate-300";
}

export function EsiBadge({ level, size = "sm" }: { level: number | null; size?: "sm" | "lg" }) {
  const tone = level ? ESI_TONE[level] : null;
  return (
    <span
      title={tone ? `ESI ${level} · ${tone.label}` : "ESI not set"}
      className={`inline-flex items-center rounded-full font-bold tabular-nums ${size === "lg" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs"} ${tone?.badge ?? "bg-slate-200 text-slate-700"}`}
    >
      ESI {level ?? "—"}
    </span>
  );
}

/* ------------------------------------------------------------ Body dot */

const BACK = new Set(["upper-back", "mid-back", "lower-back", "buttocks"]);

/** Older check-ins used side-less names ("upper-arm", "knees"); map them to a body-model region. */
export function resolveBodyArea(area: string | null): string | null {
  if (!area || area === "general") return area;
  if (BODY_PARTS.some((p) => p.id === area)) return area;
  const singular = area.replace(/s$/, "");
  for (const candidate of [`right-${area}`, `right-${singular}`, singular]) {
    if (BODY_PARTS.some((p) => p.id === candidate)) return candidate;
  }
  return area;
}

export function bodyAreaLabel(area: string | null, view?: string | null): string {
  if (!area) return "Not recorded";
  if (area === "general") return "No specific spot (general symptoms)";
  const part = BODY_PARTS.find((p) => p.id === resolveBodyArea(area));
  const label = part?.label ?? area.replaceAll("-", " ");
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}${view === "back" ? " (back)" : ""}`;
}

/** Tiny body figure with a dot where the patient pinned their pain. */
export function BodyDot({ area, size = 58 }: { area: string | null; size?: number }) {
  const part = BODY_PARTS.find((p) => p.id === resolveBodyArea(area));
  const back = area ? BACK.has(area) : false;
  return (
    <figure className="flex shrink-0 flex-col items-center" title={part ? `${part.label}${back ? " (back)" : ""}` : area === "general" ? "No specific spot" : "No body area"}>
      <svg viewBox="40 0 160 370" width={size * 0.62} height={size} aria-hidden="true">
        <g stroke="#a9b8cc" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="120" cy="36" r="20" fill="#a9b8cc" stroke="none" />
          <path d="M120 58 V78" strokeWidth="12" />
          <path d="M94 88 Q120 78 146 88 L142 200 Q120 210 98 200 Z" fill="#a9b8cc" strokeWidth="4" />
          <path d="M92 92 L66 160 L58 212" strokeWidth="13" />
          <path d="M148 92 L174 160 L182 212" strokeWidth="13" />
          <path d="M108 200 L104 280 L100 350" strokeWidth="16" />
          <path d="M132 200 L136 280 L140 350" strokeWidth="16" />
        </g>
        {part ? <circle cx={120 + part.x} cy={part.y} r="15" fill="#ffcb05" stroke="#00274c" strokeWidth="6" /> : null}
      </svg>
      {back ? <figcaption className="text-[9px] font-bold uppercase text-[#00274c]/60">back</figcaption> : null}
    </figure>
  );
}

/* ------------------------------------------------------------ Wait bar */

/** Elapsed wait against the estimate; turns red once a patient waits longer than quoted. */
export function WaitBar({ arrivedAt, estimateMin, now }: { arrivedAt: string; estimateMin: number | null; now: number }) {
  const elapsed = Math.max(0, Math.round((now - Date.parse(arrivedAt)) / 60000));
  if (estimateMin == null || estimateMin <= 0) {
    return <p className="text-xs text-[#00274c]/70">Waiting {elapsed} min</p>;
  }
  const ratio = elapsed / estimateMin;
  const tone = ratio >= 1 ? "bg-red-600" : ratio >= 0.75 ? "bg-amber-400" : "bg-emerald-500";
  return (
    <div className="w-full">
      <div className="flex justify-between text-xs">
        <span className={ratio >= 1 ? "font-semibold text-red-700" : "text-[#00274c]/75"}>
          {ratio >= 1 ? `Over by ${elapsed - estimateMin} min` : `Waiting ${elapsed} min`}
        </span>
        <span className="text-[#00274c]/60">est. {estimateMin} min</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={estimateMin} aria-valuenow={Math.min(elapsed, estimateMin)} aria-label="Wait against estimate">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
    </div>
  );
}

/* --------------------------------------------------------- Intake bits */

export function painScore(symptoms: string): number | null {
  const match = /Pain (\d{1,2})\/10/i.exec(symptoms);
  return match ? Number(match[1]) : null;
}

/** The reason line the patient typed, without the checklist and pain suffixes. */
export function symptomSummary(symptoms: string, max = 90): string {
  const reason = symptoms.split(/\s+Symptoms:\s+/i)[0].replace(/\s*Pain \d{1,2}\/10\.?/i, "").trim();
  return reason.length > max ? reason.slice(0, max - 1) + "…" : reason;
}

export function PainPill({ score }: { score: number | null }) {
  if (score == null) return null;
  const tone = score >= 7 ? "bg-red-50 text-red-800 ring-red-200" : score >= 4 ? "bg-amber-50 text-amber-900 ring-amber-200" : "bg-slate-50 text-slate-700 ring-slate-200";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${tone}`}>Pain {score}/10</span>;
}

/* --------------------------------------------------------------- Actors */

export function actorLabel(actor: string): { text: string; tone: string } {
  switch (actor) {
    case "grok_comp_bot_1": return { text: "Grok · Triage", tone: "bg-[#ffcb05] text-[#00274c]" };
    case "grok_comp_bot_2": return { text: "Grok · Discharge", tone: "bg-[#ffcb05] text-[#00274c]" };
    case "system": return { text: "Grok fallback", tone: "bg-[#ffcb05]/30 text-[#00274c]" };
    case "staff": return { text: "Staff", tone: "bg-sky-100 text-sky-900" };
    case "patient": return { text: "Patient", tone: "bg-slate-100 text-slate-800" };
    default: return { text: actor.replaceAll("_", " "), tone: "bg-slate-100 text-slate-800" };
  }
}

/* ----------------------------------------------------- Event sentences */

export type FeedEvent = {
  id: string;
  type: string;
  actor: string;
  patientName?: string | null;
  locationId?: string | null;
  occurredAt: string;
  payload?: unknown;
};

const TASK_NAMES: Record<string, string> = {
  publish_avs: "publish the after-visit summary",
  book_followup: "book a follow-up",
  reassign_provider: "reassign the provider",
  reassign_room: "move to another room",
  mark_no_show: "mark a no-show",
  offer_reschedule: "offer to reschedule",
  cancel_visit: "cancel the visit",
  reschedule_followup: "reschedule a follow-up",
  escalate_beyond_notify: "escalate for reassessment",
  send_care_message: "send a care message",
};

export function taskName(type: string): string {
  return TASK_NAMES[type] ?? type.replaceAll("_", " ");
}

function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

/** One plain-English line per event, e.g. "Grok triaged Grokky Balboa → ESI 2". */
export function describeEvent(event: FeedEvent): { icon: string; text: string } {
  const p = (event.payload && typeof event.payload === "object" ? event.payload : {}) as Record<string, unknown>;
  const who = event.patientName ?? "a patient";
  const flags = Array.isArray(p.red_flags) ? (p.red_flags as unknown[]).map(str).filter(Boolean) : [];
  switch (event.type) {
    case "patient.checked_in": return { icon: "📝", text: `${who} checked in${p.body_area && p.body_area !== "general" ? ` · ${str(p.body_area).replaceAll("-", " ")}` : ""}` };
    case "triage.written": return { icon: "🧭", text: `Triaged ${who} → ESI ${str(p.esi_level)}${flags.length ? ` · flagged ${flags.join(", ")}` : ""}` };
    case "patient.escalated": return { icon: "🚩", text: `Escalated ${who}${flags.length ? `: ${flags.join(", ")}` : ""}` };
    case "esi.overridden": return { icon: "✏️", text: `Changed ${who} from ESI ${str(p.original)} to ESI ${str(p.new)}` };
    case "redflag.acknowledged": return { icon: "✅", text: `Acknowledged “${str(p.flag)}” for ${who}` };
    case "patient.called": return { icon: "📣", text: `Called ${who} to ${str(p.room_name) || "a room"}` };
    case "visit.started": return { icon: "🩺", text: `Started ${who}'s visit${p.room_name ? ` in ${str(p.room_name)}` : ""}` };
    case "visit.completed": return { icon: "🏁", text: `Completed ${who}'s visit` };
    case "avs.drafted": return { icon: "📄", text: `Drafted the after-visit summary for ${who}` };
    case "avs.edited": return { icon: "✏️", text: `Edited ${who}'s after-visit summary` };
    case "avs.approved": return { icon: "📬", text: `Published ${who}'s after-visit summary` };
    case "followup.suggested": return { icon: "📅", text: `Suggested a follow-up for ${who}` };
    case "followup.booked": return { icon: "📅", text: `Booked a follow-up for ${who}` };
    case "followup.sent": return { icon: "💬", text: `Sent a follow-up check-in to ${who}` };
    case "followup.reply": return { icon: p.getting_worse ? "⚠️" : "💬", text: `${who} replied to follow-up${p.getting_worse ? " · getting worse" : ""}` };
    case "patient.left": return { icon: "🚪", text: `${who} left (${str(p.left_reason).replaceAll("_", " ") || "no reason"})` };
    case "patient.no_show": return { icon: "🚪", text: `${who} did not show when called` };
    case "provider.late": return { icon: "⏰", text: `A provider is running ${str(p.late_minutes)} min late` };
    case "provider.available": return { icon: "🧑‍⚕️", text: "A provider is available again" };
    case "room.down": return { icon: "⛔", text: `A room went down${p.reason ? `: ${str(p.reason)}` : ""}` };
    case "room.occupied": return { icon: "🚪", text: `Room occupied by ${who}` };
    case "room.cleaning": return { icon: "🧽", text: "Room set to cleaning" };
    case "room.available": return { icon: "🟢", text: "Room is ready again" };
    case "task.created": return { icon: "🗂️", text: `Asked staff to ${taskName(str(p.task_type))}${event.patientName ? ` for ${who}` : ""}` };
    case "task.approved": return { icon: "👍", text: `Approved: ${taskName(str(p.task_type))}${event.patientName ? ` for ${who}` : ""}` };
    case "task.rejected": return { icon: "👎", text: `Rejected: ${taskName(str(p.task_type))}${event.patientName ? ` for ${who}` : ""}` };
    case "patient.message_sent": return { icon: "✉️", text: `${who} sent a message` };
    case "patient.wait_time_replied": return { icon: "💬", text: `Answered ${who}'s wait-time question` };
    case "staff.message_sent": return { icon: "💬", text: `Replied to ${who}` };
    case "patient.worsening_reported": return { icon: "⚠️", text: `${who} reported worsening symptoms` };
    case "patient.feedback": return { icon: "⭐", text: `${who} rated the visit ${str(p.overall)}/5` };
    case "patient.status_page_updated": return { icon: "🔄", text: `Updated ${who}'s status page` };
    case "flow.plan_updated": return { icon: "🧠", text: `Re-planned the queue: ${str(p.summary)}` };
    case "grok.timeout": return { icon: "⏱️", text: `Grok didn't answer ${who}'s ${str(p.workflow)} within ${Math.round(Number(p.waited_ms) / 1000) || 60} s, so the backup rules handled it` };
    case "patient.care_focus_updated": return { icon: "🧑‍⚕️", text: `Set ${who}'s care focus` };
    default: return { icon: "•", text: `${event.type.replace(/[._]/g, " ")}${event.patientName ? ` · ${who}` : ""}` };
  }
}
