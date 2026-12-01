"use client";

import { useEffect, useState } from "react";

type Row = { id: string; type: string; actor: string; patientName: string | null; occurredAt: string };

export default function AuditPage() {
  const [events, setEvents] = useState<Row[]>([]);

  useEffect(() => {
    void fetch("/api/staff/events")
      .then((response) => response.json())
      .then((body: { events?: Row[] }) => setEvents(body.events ?? []));
  }, []);

  return (
    <div>
      <h1 className="text-3xl font-semibold text-[#00274c]">Audit log</h1>
      <ul className="mt-4 space-y-2">
        {events.map((event) => (
          <li key={event.id} className="rounded-2xl border border-[#00274c]/15 bg-white px-4 py-3 text-sm">
            <p className="font-semibold">{event.type}</p>
            <p className="text-[#00274c]/70">{event.patientName ?? "Clinic"} · {event.actor} · {new Date(event.occurredAt).toLocaleString()}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
