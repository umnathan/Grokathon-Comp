"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { sendJson } from "./api-client";
import { formatWhen } from "./format";
import { useStaffName } from "./staff-identity";
import { useStaffLocation } from "./staff-location";
import { actorLabel, EsiBadge, taskName } from "./ui";

type Task = {
  id: string;
  type: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  title: string;
  rationale: string;
  recommendedAction: string;
  expectedBenefit: string;
  createdBy: string;
  decidedBy: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  patient: { id: string; name: string; locationName: string; esiLevel: number | null; checkInCode: string; status: string } | null;
};

const TYPE_ICON: Record<string, string> = {
  publish_avs: "📄",
  book_followup: "📅",
  reassign_provider: "🧑‍⚕️",
  reassign_room: "🚪",
  mark_no_show: "🚷",
  offer_reschedule: "🔁",
  cancel_visit: "✖️",
  reschedule_followup: "📅",
  escalate_beyond_notify: "🚩",
  send_care_message: "💬",
};

export function ApprovalsInbox() {
  const { location } = useStaffLocation();
  const { name } = useStaffName();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<"pending" | "decided">("pending");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const query = new URLSearchParams({ status: "all" });
        if (location) query.set("location", location.id);
        const response = await fetch(`/api/staff/tasks?${query}`, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const body = (await response.json()) as { tasks: Task[] };
        if (!ignore) { setTasks(body.tasks); setFailed(false); }
      } catch {
        if (!ignore) setFailed(true);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => { ignore = true; clearInterval(timer); };
  }, [location, reload]);

  async function decide(task: Task, decision: "approve" | "reject") {
    setPending(`${decision}:${task.id}`);
    setErrors((current) => ({ ...current, [task.id]: "" }));
    try {
      await sendJson(`/api/tasks/${task.id}/${decision}`, "POST", {
        note: notes[task.id]?.trim() || (decision === "approve" ? `Approved by ${name}.` : `Rejected by ${name}.`),
        decidedBy: name,
      });
      setReload((value) => value + 1);
    } catch (error) {
      setErrors((current) => ({ ...current, [task.id]: error instanceof Error ? error.message : "That did not apply." }));
    } finally {
      setPending(null);
    }
  }

  const open = (tasks ?? []).filter((task) => task.status === "pending");
  const decided = (tasks ?? []).filter((task) => task.status !== "pending").slice(0, 30);
  const shown = tab === "pending" ? open : decided;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Grok approvals</h1>
          <p className="mt-1 max-w-2xl text-sm text-[#00274c]/75">
            Grok handles routine front-desk work on its own. Anything that changes a patient’s care waits here for a human: one click to approve, one to reject.
            <span className="font-semibold text-[#00274c]"> {location?.name.en ?? "All clinics"}</span>.
          </p>
        </div>
        <div className="flex gap-1 rounded-full border border-[#00274c]/15 bg-white p-1" role="tablist">
          {([["pending", `Waiting on you · ${open.length}`], ["decided", "Recently decided"]] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
              className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-semibold ${tab === value ? "bg-[#00274c] text-[#ffcb05]" : "hover:bg-slate-100"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {failed ? <p className="mt-4 text-sm" role="status">Could not refresh approvals. Showing the last loaded list.</p> : null}
      {tasks === null && !failed ? <p className="mt-6 text-sm">Loading approvals…</p> : null}
      {tasks !== null && shown.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-[#00274c]/25 bg-white p-10 text-center">
          <p className="text-3xl" aria-hidden="true">{tab === "pending" ? "✨" : "🗂️"}</p>
          <p className="mt-2 font-semibold">{tab === "pending" ? "Nothing waiting on you" : "No decisions yet"}</p>
          <p className="mt-1 text-sm text-[#00274c]/70">
            {tab === "pending" ? "Grok’s proposals appear here as they come in: after-visit summaries, follow-ups, room moves, no-shows." : "Approved and rejected proposals show up here."}
            {tab === "pending" ? <> Try a drill on the <Link className="font-semibold underline" href="/staff/scenario">Scenario</Link> page.</> : null}
          </p>
        </div>
      ) : null}

      <ul className="mt-6 grid gap-4 lg:grid-cols-2">
        {shown.map((task) => {
          const actor = actorLabel(task.createdBy);
          return (
            <li key={task.id} className={`flex flex-col rounded-2xl border bg-white p-5 ${task.status === "pending" ? "border-[#ffcb05] shadow-[inset_4px_0_0_#ffcb05]" : "border-[#00274c]/15"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-xl" aria-hidden="true">{TYPE_ICON[task.type] ?? "🗂️"}</span>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#00274c]/60">Proposal · {taskName(task.type)}</p>
                    <h2 className="font-semibold leading-snug">{task.title}</h2>
                  </div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${actor.tone}`}>{actor.text}</span>
              </div>

              {task.patient ? (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  <Link href={`/staff/patients/${task.patient.id}`} className="font-semibold underline underline-offset-4">{task.patient.name}</Link>
                  <EsiBadge level={task.patient.esiLevel} />
                  <span className="text-xs text-[#00274c]/65">{task.patient.locationName} · {task.patient.checkInCode}</span>
                  {task.status === "pending" && ["left", "completed"].includes(task.patient.status) && !["publish_avs", "book_followup", "send_care_message", "reschedule_followup"].includes(task.type) ? (
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold">Patient already {task.patient.status === "left" ? "left" : "discharged"}: reject to close</span>
                  ) : null}
                </p>
              ) : null}

              <dl className="mt-3 grid gap-2 text-sm">
                <div className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-xs font-semibold text-[#00274c]/60">Why Grok is asking</dt><dd>{task.rationale}</dd></div>
                <div className="rounded-xl bg-slate-50 px-3 py-2"><dt className="text-xs font-semibold text-[#00274c]/60">Recommended action</dt><dd>{task.recommendedAction}</dd></div>
                <div className="rounded-xl bg-emerald-50 px-3 py-2 text-emerald-900"><dt className="text-xs font-semibold opacity-70">Expected benefit</dt><dd>{task.expectedBenefit}</dd></div>
              </dl>

              {task.status === "pending" ? (
                <div className="mt-auto pt-4">
                  {task.type === "publish_avs" && task.patient ? (
                    <p className="mb-2 text-xs"><Link href={`/staff/patients/${task.patient.id}`} className="font-semibold underline">Review or edit the summary draft</Link> before publishing.</p>
                  ) : null}
                  <label className="block text-xs font-semibold text-[#00274c]/70">
                    Note (optional)
                    <input value={notes[task.id] ?? ""} onChange={(e) => setNotes((c) => ({ ...c, [task.id]: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-[#00274c]/20 px-3 py-2 text-sm font-normal" placeholder="Saved on the decision" />
                  </label>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" disabled={pending !== null} onClick={() => void decide(task, "approve")}
                      className="cursor-pointer rounded-full bg-[#00274c] px-5 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-60">
                      {pending === `approve:${task.id}` ? "Approving…" : "Approve"}
                    </button>
                    <button type="button" disabled={pending !== null} onClick={() => void decide(task, "reject")}
                      className="cursor-pointer rounded-full border border-[#00274c]/30 px-5 py-2 text-sm font-semibold disabled:opacity-60">
                      {pending === `reject:${task.id}` ? "Rejecting…" : "Reject"}
                    </button>
                    <span className="text-xs text-[#00274c]/60">Proposed {formatWhen(task.createdAt)} ET</span>
                  </div>
                  {errors[task.id] ? <p className="mt-2 text-sm text-red-800" role="alert">{errors[task.id]}</p> : null}
                </div>
              ) : (
                <p className={`mt-4 rounded-xl px-3 py-2 text-sm font-medium ${task.status === "approved" ? "bg-emerald-50 text-emerald-900" : "bg-slate-100"}`}>
                  {task.status === "approved" ? "✓ Approved" : task.status === "rejected" ? "✗ Rejected" : "Cancelled"}
                  {task.decidedBy ? ` by ${task.decidedBy}` : ""}{task.decidedAt ? ` · ${formatWhen(task.decidedAt)} ET` : ""}
                  {task.decisionNote ? <span className="block text-xs opacity-80">“{task.decisionNote}”</span> : null}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
