/**
 * Workflow 2 local fallback. SPEC.md §5.
 * Grok Comp Bot 2 owns the implementation. This file only freezes the types.
 *
 * `runDischargeFallback` replaces the POST to `GROKBOT_DISCHARGE_WEBHOOK_URL`
 * when that URL is unset. It must save the AVS draft and instructions, set
 * the room to `cleaning` and then `available`, draft a follow-up, and leave
 * `avsFinal` unset. It must not set a patient to `called`.
 *
 * `applyFollowUpReply` runs when a follow-up reply arrives and the discharge
 * URL is unset. A `gettingWorse` reply sets `Visit.gettingWorse` and writes
 * `followup.reply`.
 */

export type DischargeFallbackInput = {
  patientId: string;
  /** Header value, for example `discharge:pat_syn_alex`. */
  idempotencyKey: string;
};

export type DischargeFallbackResult = {
  patientId: string;
  status: "completed";
  roomStatus: "available" | null;
  avsDraftSaved: boolean;
  avsVisibleToPatient: false;
  taskIds: string[];
  replayed: boolean;
};

export type FollowUpReplyInput = {
  patientId: string;
  gettingWorse: boolean;
  body: string;
  /** Header value, for example `followup.reply:pat_syn_alex`. */
  idempotencyKey: string;
};

export type FollowUpReplyResult = {
  patientId: string;
  gettingWorse: boolean;
  replayed: boolean;
};

export async function runDischargeFallback(
  input: DischargeFallbackInput,
): Promise<DischargeFallbackResult> {
  void input;
  throw new Error(
    "runDischargeFallback is owned by Grok Comp Bot 2 and is not implemented in the scaffold.",
  );
}

export async function applyFollowUpReply(
  input: FollowUpReplyInput,
): Promise<FollowUpReplyResult> {
  void input;
  throw new Error(
    "applyFollowUpReply is owned by Grok Comp Bot 2 and is not implemented in the scaffold.",
  );
}
