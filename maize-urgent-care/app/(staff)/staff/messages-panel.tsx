"use client";

import { useEffect, useRef, useState } from "react";

import { sendJson } from "./api-client";
import { formatWhen } from "./format";

type ThreadMessage = {
  id: string;
  sender: "patient" | "staff" | "grok" | "clinic";
  body: string;
  sentAt: string;
  changesCare: boolean;
};

const SENDER_LABEL: Record<ThreadMessage["sender"], string> = {
  patient: "Patient",
  staff: "Front desk",
  grok: "Grok (auto-reply)",
  clinic: "Clinic update",
};

const QUICK_REPLIES = [
  "Thanks for your patience. You’re still in line and we’ll call you as soon as a room opens.",
  "Yes, that’s fine. Keep this page open so you see when you’re called.",
  "A staff member is coming out to check on you now.",
];

export function MessagesPanel({ patientId }: { patientId: string }) {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let ignore = false;
    async function load() {
      const response = await fetch(`/api/staff/patients/${patientId}/messages`, { cache: "no-store" }).catch(() => null);
      if (!response?.ok || ignore) return;
      const payload = (await response.json()) as { messages: ThreadMessage[]; awaitingReply: boolean };
      setMessages(payload.messages);
      setAwaitingReply(payload.awaitingReply);
    }
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [patientId, reload]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  async function reply(text: string) {
    if (!text.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      await sendJson(`/api/staff/patients/${patientId}/messages`, "POST", { body: text });
      setDraft("");
      setReload((value) => value + 1);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "The reply did not send.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-[#00274c]/15 bg-white p-5" aria-labelledby="staff-messages">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="staff-messages" tabIndex={-1} className="scroll-mt-28 text-lg font-semibold">Patient messages</h2>
        {awaitingReply ? (
          <span className="rounded-full bg-[#ffcb05] px-3 py-1 text-xs font-semibold">Needs a reply</span>
        ) : messages.length ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">Up to date</span>
        ) : null}
      </div>
      {messages.length === 0 ? (
        <p className="mt-2 text-sm text-[#00274c]/75">No messages yet. Patients can ask questions from their visit page.</p>
      ) : (
        <ol ref={listRef} className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
          {messages.map((message) => (
            <li key={message.id} className={"rounded-xl px-3 py-2 text-sm " + (message.sender === "patient" ? "bg-[#00274c] text-white" : message.sender === "staff" ? "bg-[#ffcb05]/25" : "bg-slate-100")}>
              <p className={"text-xs font-semibold " + (message.sender === "patient" ? "text-[#ffcb05]" : "text-[#00274c]/70")}>
                {SENDER_LABEL[message.sender]} · {formatWhen(message.sentAt)} ET{message.changesCare ? " · care-changing (approved)" : ""}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words">{message.body}</p>
            </li>
          ))}
        </ol>
      )}
      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void reply(draft);
        }}
      >
        <div className="flex flex-wrap gap-2">
          {QUICK_REPLIES.map((text) => (
            <button key={text} type="button" disabled={pending} onClick={() => setDraft(text)} className="cursor-pointer rounded-full border border-[#00274c]/20 px-3 py-1 text-xs hover:bg-slate-100 disabled:opacity-50">
              {text.length > 42 ? text.slice(0, 40) + "…" : text}
            </button>
          ))}
        </div>
        <label className="mt-3 block text-sm font-semibold" htmlFor="staff-reply">Reply to the patient</label>
        <textarea id="staff-reply" value={draft} maxLength={500} rows={2} onChange={(event) => setDraft(event.target.value)}
          className="mt-1 w-full rounded-xl border border-[#00274c]/20 p-3 text-sm" placeholder="Visible on the patient’s visit page right away." />
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-xs text-[#00274c]/70">Do not give a diagnosis in messages. {draft.length}/500</p>
          <button type="submit" disabled={pending || !draft.trim()} className="cursor-pointer rounded-lg bg-[#00274c] px-4 py-2 text-sm font-semibold text-[#ffcb05] disabled:opacity-50">
            {pending ? "Sending…" : "Send reply"}
          </button>
        </div>
        {error ? <p role="alert" className="mt-2 text-sm text-red-800">{error}</p> : null}
      </form>
    </section>
  );
}
