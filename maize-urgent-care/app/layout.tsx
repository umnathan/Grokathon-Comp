import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Maize Urgent Care",
  description: "Doctors treat patients. Grok Bot runs everything else.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F6F1E7] font-sans text-[#00274C] antialiased">{children}</body>
    </html>
  );
}
