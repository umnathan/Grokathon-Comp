import type { Metadata } from "next";

import { VisitDetail } from "../../visit-view";

export const metadata: Metadata = {
  title: "Visit · Maize Urgent Care",
};

export default async function StaffVisitPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <VisitDetail patientId={id} />;
}
