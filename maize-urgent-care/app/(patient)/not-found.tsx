import Link from "next/link";

export default function PatientNotFound() {
  return (
    <main className="mx-auto grid min-h-[70svh] w-full max-w-3xl place-items-center px-5 py-12 text-center">
      <section className="premium-card w-full p-8 sm:p-12">
        <p className="text-xs font-bold uppercase tracking-[.18em]">404</p>
        <h1 className="mt-4 font-serif text-3xl">This page isn’t available</h1>
        <p className="mt-3 text-sm text-[#00274C]/70">Esta página no está disponible.</p>
        <Link href="/" className="premium-primary mt-6">Return home / Volver al inicio</Link>
      </section>
    </main>
  );
}

