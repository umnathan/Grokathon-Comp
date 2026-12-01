import { redirect } from "next/navigation";

/** The optimizer now lives inside the board; keep old links working. */
export default function StaffFlowPage() {
  redirect("/staff/board?view=flow");
}
