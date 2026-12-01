export function StaffPlaceholder({
  title,
  note,
}: {
  title: string;
  note: string;
}) {
  return (
    <section className="rounded-2xl border border-[#00274c]/15 bg-white p-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-3 text-sm leading-relaxed text-[#00274c]/80">{note}</p>
    </section>
  );
}
