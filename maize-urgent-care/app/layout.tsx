import type { Metadata, Viewport } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Maize Urgent Care", template: "%s · Maize Urgent Care" },
  description: "A simpler way to check in and follow your urgent care visit.",
  icons: { icon: { url: "/icon.svg?v=2", type: "image/svg+xml" } },
};

export const viewport: Viewport = { themeColor: "#00274C" };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F6F1E7] font-sans text-[#00274C] antialiased">{children}</body>
    </html>
  );
}

