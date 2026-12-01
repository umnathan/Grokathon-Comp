"use client";

export default function PatientError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto grid min-h-[70svh] w-full max-w-3xl place-items-center px-5 py-12 text-center">
      <section className="premium-card w-full p-8 sm:p-12">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#FFCB05] text-2xl font-bold" aria-hidden="true">!</span>
        <h1 className="mt-5 font-serif text-3xl">We couldn’t open this page</h1>
        <p className="mt-3 text-sm text-[#00274C]/70">No pudimos abrir esta página. Check your connection and try again.</p>
        <button type="button" onClick={reset} className="premium-primary mt-6">Try again / Reintentar</button>
      </section>
    </main>
  );
}

