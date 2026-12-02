import type { Metadata } from "next";
import { ScenarioPanel } from "@/components/ScenarioPanel";

export const metadata: Metadata = { title: "Scenario drills" };

export default function StaffScenarioPage() {
  return <ScenarioPanel />;
}
