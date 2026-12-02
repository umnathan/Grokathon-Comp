import type { Metadata } from "next";

import { RoomsView } from "../rooms-view";

export const metadata: Metadata = {
  title: "Rooms",
};

export default function StaffRoomsPage() {
  return <RoomsView />;
}
