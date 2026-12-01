import type { Metadata } from "next";

import { StaffBoard } from "../board-view";

export const metadata: Metadata = {
  title: "Live board · Maize Urgent Care",
};

export default function StaffBoardPage() {
  return <StaffBoard />;
}
