import Image from "next/image";
import Link from "next/link";

import { DISCLAIMER } from "@/lib/copy";

import { StaffIdentityChip, StaffIdentityProvider } from "./staff-identity";
import { StaffLocationProvider, StaffLocationSelect } from "./staff-location";
import { StaffNav } from "./staff-nav";

export default function StaffLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <StaffLocationProvider><StaffIdentityProvider><div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-[#00274c]/15 bg-[#00274c] text-[#ffcb05] shadow-sm">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-8 lg:px-10">
          <Link href="/staff" className="flex items-center gap-2 text-lg font-semibold">
            <Image src="/icon.svg" alt="" width={32} height={32} className="size-8 shrink-0 rounded-lg ring-1 ring-[#ffcb05]/40" />
            <span>Maize Urgent Care<span className="ml-2 text-sm font-medium text-[#ffcb05]/80">Staff</span></span>
          </Link>
          <div className="order-last w-full lg:order-none lg:w-auto"><StaffNav /></div>
          <div className="flex flex-wrap items-center gap-2">
            <StaffLocationSelect />
            <StaffIdentityChip />
          </div>
        </div>
      </header>
      <p className="bg-[#ffcb05] px-4 py-1.5 text-center text-xs font-medium text-[#00274c] sm:px-8 lg:px-10">
        {DISCLAIMER} Grok proposes; staff approve anything that changes care.
      </p>
      <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-8 lg:px-10">{children}</main>
    </div></StaffIdentityProvider></StaffLocationProvider>
  );
}
