import { grokTokenMatches } from "@/lib/auth";
import { seedClinic } from "@/lib/seedClinic";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!process.env.GROKBOT_API_TOKEN?.trim()) {
    return Response.json(
      { error: "GROKBOT_API_TOKEN is unset. Reset is disabled." },
      { status: 401 },
    );
  }
  if (!grokTokenMatches(req)) {
    return Response.json({ error: "Missing or wrong bearer token." }, { status: 401 });
  }

  const counts = await seedClinic();
  return Response.json({ ok: true, ...counts });
}
