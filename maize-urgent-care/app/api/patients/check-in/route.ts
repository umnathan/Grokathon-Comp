import { CheckInError, createCheckIn, parseCheckIn } from "@/lib/checkIn";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }

  try {
    const created = await createCheckIn(parseCheckIn(body));
    return Response.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof CheckInError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Check-in failed." }, { status: 500 });
  }
}
