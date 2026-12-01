/**
 * Scenario-button fallback. SPEC.md scenario panel.
 * Grok Comp Bot 2 owns the implementation. This file only freezes the types.
 *
 * `runScenarioFallback` replaces the POST to `GROKBOT_SCENARIO_WEBHOOK_URL`
 * when that URL is unset. It may update status-page text and insert tasks.
 * It must not set a patient to `called`.
 */

export type ScenarioEventName =
  | "provider.late"
  | "room.down"
  | "patient.no_show";

export type ScenarioFallbackInput = {
  event: ScenarioEventName;
  idempotencyKey: string;
  issue: string;
  whyItMatters: string;
  recommendedAction: string;
  expectedBenefit: string;
  providerId?: string;
  lateMinutes?: number;
  expectedBackAt?: string;
  roomId?: string;
  reason?: string;
  patientId?: string;
  affectedPatientIds?: string[];
};

export type ScenarioFallbackResult = {
  applied: string[];
  taskIds: string[];
  replayed: boolean;
};

export async function runScenarioFallback(
  input: ScenarioFallbackInput,
): Promise<ScenarioFallbackResult> {
  void input;
  throw new Error(
    "runScenarioFallback is owned by Grok Comp Bot 2 and is not implemented in the scaffold.",
  );
}
