"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  {
    href: "/staff/board",
    label: "Board",
    match: (path: string) =>
      path === "/staff" ||
      path === "/staff/board" ||
      path.startsWith("/staff/patients"),
  },
  {
    href: "/staff/rooms",
    label: "Rooms",
    match: (path: string) => path.startsWith("/staff/rooms"),
  },
  {
    href: "/staff/doctors",
    label: "Doctors",
    match: (path: string) => path.startsWith("/staff/doctors"),
  },
  {
    href: "/staff/scenario",
    label: "Scenario",
    match: (path: string) => path.startsWith("/staff/scenario"),
  },
  {
    href: "/staff/pulse",
    label: "Pulse",
    match: (path: string) => path.startsWith("/staff/pulse"),
  },
  {
    href: "/staff/audit",
    label: "Audit",
    match: (path: string) => path.startsWith("/staff/audit"),
  },
];

export function StaffNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-wrap gap-4 text-sm font-medium">
      {links.map((link) => {
        const active = link.match(pathname);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "underline decoration-[#ffcb05] decoration-2 underline-offset-4"
                : undefined
            }
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
