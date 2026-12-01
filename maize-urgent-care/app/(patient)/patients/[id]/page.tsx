import { StatusBoard } from "@/components/StatusBoard";
import { loadPatientStatus } from "@/lib/patientView";

export default async function PatientStatusPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const initial = await loadPatientStatus(id);
  return <StatusBoard patientId={id} initial={initial} />;
}
