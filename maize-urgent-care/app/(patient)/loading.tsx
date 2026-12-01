export default function PatientLoading() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-5 py-10 sm:px-8" aria-label="Loading / Cargando">
      <div className="premium-skeleton h-5 w-32" />
      <div className="mt-10 premium-skeleton h-12 w-3/4 max-w-xl" />
      <div className="mt-4 premium-skeleton h-5 w-1/2 max-w-md" />
      <div className="mt-8 grid gap-5 lg:grid-cols-2"><div className="premium-skeleton h-64"/><div className="premium-skeleton h-64"/></div>
    </main>
  );
}

