import type { Metadata } from "next";
import { PulseList } from "@/components/PulseList";

export const metadata: Metadata = { title: "Clinic Pulse" };

export default function StaffPulsePage() {
  return <PulseList />;
}
