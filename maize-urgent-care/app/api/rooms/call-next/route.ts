import { StaffError, rejectIfBot, callNext } from "@/lib/staffOps";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    rejectIfBot(req);
    
    const result = await callNext();
    return Response.json(result);
  } catch (error) {
    if (error instanceof StaffError) return Response.json(error.body, { status: error.status });
    console.error(error);
    return Response.json({ error: "server_error", message: "Staff action failed." }, { status: 500 });
  }
}
