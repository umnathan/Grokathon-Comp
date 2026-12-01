export function StaffPlaceholder({ title }: { title: string }) {
  return (
    <section className="rounded-2xl border border-[#00274c]/15 bg-white p-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-3 text-sm font-medium">Owned by Grok Comp Bot 2.</p>
    </section>
  );
}
