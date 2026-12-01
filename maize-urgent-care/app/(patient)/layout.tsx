import type { ReactNode } from "react";
import { PatientTheme } from "@/components/PatientTheme";

export default function PatientLayout({children}:{children:ReactNode}) {
  return <PatientTheme>{children}</PatientTheme>;
}
