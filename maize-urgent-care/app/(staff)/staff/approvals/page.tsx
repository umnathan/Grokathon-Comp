import type { Metadata } from "next";
import { ApprovalsInbox } from "../approvals-view";

export const metadata: Metadata = { title: "Approvals" };

export default function StaffApprovalsPage() {
  return <ApprovalsInbox />;
}
