import type { Metadata } from "next";
import { DoctorsView } from "../doctors-view";

export const metadata: Metadata = { title: "Doctors" };

export default function DoctorsPage() {
  return <DoctorsView />;
}
