import Link from "next/link";

const links = [
  { href: "/staff/board", label: "Board" },
  { href: "/staff/rooms", label: "Rooms" },
  { href: "/staff/scenario", label: "Scenario" },
  { href: "/staff/pulse", label: "Pulse" },
];

export default function StaffLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-[#00274c]/15 bg-[#00274c] text-[#ffcb05]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link href="/staff" className="text-lg font-semibold">
            Staff
          </Link>
          <nav className="flex flex-wrap gap-4 text-sm font-medium">
            {links.map((link) => (
              <Link key={link.href} href={link.href}>
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-6 py-8">{children}</div>
    </div>
  );
}
