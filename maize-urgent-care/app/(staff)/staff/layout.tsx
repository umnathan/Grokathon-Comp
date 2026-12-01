import Link from "next/link";

import { DISCLAIMER } from "@/lib/copy";

import { StaffNav } from "./staff-nav";
import { StaffLocationProvider, StaffLocationSelect } from "./staff-location";

export default function StaffLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <StaffLocationProvider><div className="min-h-screen">
      <header className="border-b border-[#00274c]/15 bg-[#00274c] text-[#ffcb05]">
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 sm:px-8 lg:px-10 py-4">
          <Link href="/staff" className="text-lg font-semibold">
            Maize Urgent Care
            <span className="ml-2 text-sm font-medium text-[#ffcb05]/80">Staff</span>
          </Link>
          <StaffNav />
          <StaffLocationSelect />
        </div>
      </header>
      <p className="bg-[#ffcb05] px-4 sm:px-8 lg:px-10 py-2 text-center text-sm font-medium text-[#00274c]">
        {DISCLAIMER}
      </p>
      <main className="mx-auto w-full max-w-[1440px] px-4 sm:px-8 lg:px-10 py-8">{children}</main>
    </div></StaffLocationProvider>
  );
}
