import Link from "next/link";

export default function NotFound() {
  return (
    <main className="premium-patient mx-auto grid min-h-screen w-full place-items-center bg-[#F6F1E7] px-5 py-12 text-center text-[#00274C]">
      <section className="premium-card w-full max-w-3xl p-8 sm:p-12">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#00274C] text-xl font-bold text-[#FFCB05]" aria-hidden="true">+</div>
        <p className="mt-5 text-xs font-bold uppercase tracking-[.18em]">404</p>
        <h1 className="mt-3 font-serif text-3xl">This page isn’t available</h1>
        <p className="mt-3 text-sm text-[#00274C]/70">Esta página no está disponible.</p>
        <Link href="/" className="premium-primary mt-6">Return home / Volver al inicio</Link>
      </section>
    </main>
  );
}

