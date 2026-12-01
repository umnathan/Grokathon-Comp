"use client";

import { useEffect, useRef, useState } from "react";

export type PatientThreadMessage = {
  id: string;
  direction: "inbound" | "outbound";
  sender: "patient" | "staff" | "grok" | "clinic";
  body: string;
  sentAt: string;
};

const MAX = 500;

const copy = {
  en: {
    title: "Messages",
    intro: "Ask the front desk a question. Grok replies right away and staff follow up here.",
    empty: "No messages yet. Questions about parking, wait times, or paperwork are welcome.",
    placeholder: "Type a question for the front desk…",
    send: "Send",
    sending: "Sending…",
    waiting: "Waiting for a staff reply",
    patient: "You",
    staff: "Front desk staff",
    grok: "Grok · automated",
    clinic: "Maize Urgent Care",
    failed: "Your message didn’t send. Please speak with staff at the desk.",
    urgent: "We flagged your message for the clinical team.",
    closed: "Messaging is closed for this visit.",
    safety: "Not for emergencies. If you feel unsafe, tell staff now or call 911.",
    suggestions: ["How much longer is the wait?", "Can I step outside for a moment?", "Where is the restroom?"],
  },
  es: {
    title: "Mensajes",
    intro: "Haz una pregunta a recepción. Grok responde al instante y el personal te contestará aquí.",
    empty: "Aún no hay mensajes. Puedes preguntar sobre estacionamiento, tiempos de espera o trámites.",
    placeholder: "Escribe una pregunta para recepción…",
    send: "Enviar",
    sending: "Enviando…",
    waiting: "Esperando respuesta del personal",
    patient: "Tú",
    staff: "Personal de recepción",
    grok: "Grok · automático",
    clinic: "Maize Urgent Care",
    failed: "No se pudo enviar tu mensaje. Habla con el personal en recepción.",
    urgent: "Marcamos tu mensaje para el equipo clínico.",
    closed: "Los mensajes están cerrados para esta visita.",
    safety: "No es para emergencias. Si no te sientes seguro, avisa al personal o llama al 911.",
    suggestions: ["¿Cuánto falta para que me atiendan?", "¿Puedo salir un momento?", "¿Dónde está el baño?"],
  },
};

export function PatientMessages({
  patientId,
  code,
  language,
  messages,
  awaitingReply,
  canMessage,
  onSent,
}: {
  patientId: string;
  code: string;
  language: "en" | "es";
  messages: PatientThreadMessage[];
  awaitingReply: boolean;
  canMessage: boolean;
  onSent: () => void;
}) {
  const t = copy[language];
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const count = messages.length;

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [count]);

  async function send(text: string) {
    const body = text.trim();
    if (!body || pending) return;
    setPending(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/patients/${patientId}/actions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, action: "message", body }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string; urgent?: boolean } | null;
      if (!response.ok) throw new Error(payload?.error ?? t.failed);
      setDraft("");
      if (payload?.urgent) setNotice({ text: t.urgent, tone: "ok" });
      onSent();
    } catch (error) {
      setNotice({ text: language === "es" ? t.failed : error instanceof Error ? error.message : t.failed, tone: "error" });
    } finally {
      setPending(false);
    }
  }

  const time = (value: string) =>
    new Date(value).toLocaleTimeString(language === "es" ? "es-US" : "en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Detroit" });

  return (
    <section className="premium-card mt-6 p-5 sm:p-7 print:hidden" aria-labelledby="messages-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="messages-title" className="font-serif text-2xl">{t.title}</h2>
        {awaitingReply ? (
          <span className="inline-flex items-center gap-2 rounded-full bg-[#FFCB05]/25 px-3 py-1 text-xs font-semibold">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#00274C] motion-reduce:animate-none" aria-hidden="true" />
            {t.waiting}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-[#00274C]/75">{t.intro}</p>

      {count === 0 ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-[#00274C]/75">{t.empty}</p>
      ) : (
        <ol ref={listRef} className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1" aria-live="polite">
          {messages.map((message) => {
            const mine = message.sender === "patient";
            return (
              <li key={message.id} className={"flex " + (mine ? "justify-end" : "justify-start")}>
                <div className={"max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed " + (mine
                  ? "rounded-br-md bg-[#00274C] text-white"
                  : message.sender === "staff"
                    ? "rounded-bl-md border border-[#FFCB05] bg-[#FFCB05]/15"
                    : "rounded-bl-md bg-slate-100")}>
                  <p className={"text-[11px] font-semibold " + (mine ? "text-[#FFCB05]" : "text-[#00274C]/70")}>
                    {t[message.sender]} · <time dateTime={message.sentAt}>{time(message.sentAt)}</time>
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words">{message.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {canMessage ? (
        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          {count === 0 ? (
            <div className="mb-3 flex flex-wrap gap-2">
              {t.suggestions.map((suggestion) => (
                <button key={suggestion} type="button" disabled={pending} onClick={() => void send(suggestion)}
                  className="cursor-pointer rounded-full border border-[#00274C]/20 px-3 py-1.5 text-xs font-semibold transition hover:bg-slate-100 active:scale-95 disabled:opacity-50">
                  {suggestion}
                </button>
              ))}
            </div>
          ) : null}
          <label htmlFor="patient-message" className="sr-only">{t.placeholder}</label>
          <div className="flex gap-2">
            <textarea
              id="patient-message"
              value={draft}
              maxLength={MAX}
              rows={2}
              placeholder={t.placeholder}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              className="min-h-12 flex-1 resize-none rounded-xl border border-[#00274C]/20 bg-white p-3 text-sm"
            />
            <button type="submit" disabled={pending || !draft.trim()}
              className="cursor-pointer self-end rounded-xl bg-[#00274C] px-5 py-3 text-sm font-semibold text-[#FFCB05] transition hover:bg-[#123d66] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50">
              {pending ? t.sending : t.send}
            </button>
          </div>
          <p className="mt-2 flex justify-between gap-2 text-xs text-[#00274C]/70">
            <span>{t.safety}</span>
            <span aria-hidden="true">{draft.length}/{MAX}</span>
          </p>
        </form>
      ) : (
        <p className="mt-4 text-sm text-[#00274C]/75">{t.closed}</p>
      )}
      {notice ? (
        <p role="status" className={"premium-toast mt-3 border-l-4 text-sm font-medium " + (notice.tone === "error" ? "border-l-red-700 text-red-800" : "border-l-emerald-600 text-emerald-800")}>
          {notice.text}
        </p>
      ) : null}
    </section>
  );
}
