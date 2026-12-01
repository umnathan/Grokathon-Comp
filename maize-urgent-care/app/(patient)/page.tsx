export default function PatientHomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-16">
      <p className="text-sm font-semibold tracking-wide text-[#00274c]/70">
        Maize Urgent Care
      </p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight">
        Check in from your phone
      </h1>
      <p className="mt-4 text-lg leading-relaxed">
        Doctors treat patients. Grok Bot runs everything else.
      </p>
      <p className="mt-4 text-sm leading-relaxed text-[#00274c]/80">
        This is not a diagnosis. If this is an emergency call 911.
      </p>
      <button
        type="button"
        className="mt-8 w-fit rounded-full bg-[#00274c] px-6 py-3 text-base font-semibold text-[#ffcb05]"
      >
        Check in
      </button>
    </main>
  );
}
