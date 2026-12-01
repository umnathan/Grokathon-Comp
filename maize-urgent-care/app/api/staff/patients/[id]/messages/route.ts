import { awaitingStaffReply, loadThread, MessageError, sendStaffReply } from "@/lib/messages";
import { ApiError, handle, json, readJson, rejectIfBearer } from "@/lib/staff/http";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export function GET(_req: Request, context: Context) {
  return handle(async () => {
    const { id } = await context.params;
    const messages = await loadThread(id);
    return json({ messages, awaitingReply: awaitingStaffReply(messages) });
  });
}

/** Staff reply to the patient. Grok cannot post as staff. */
export function POST(req: Request, context: Context) {
  return handle(async () => {
    rejectIfBearer(req);
    const { id } = await context.params;
    const { body } = await readJson(req);
    try {
      return json(await sendStaffReply(id, body), 201);
    } catch (error) {
      if (error instanceof MessageError) throw new ApiError(error.status, error.code, error.message);
      throw error;
    }
  });
}
