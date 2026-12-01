import { CheckInForm } from "@/components/CheckInForm";
import { findMaizeLocation } from "@/lib/locations";

export default async function CheckInPage({ searchParams }: { searchParams: Promise<{ location?: string | string[] }> }) {
  const { location } = await searchParams;
  return <CheckInForm initialLocation={findMaizeLocation(location)?.id} />;
}
