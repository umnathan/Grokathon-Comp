/**
 * The exact spot a patient tapped on the 3D body at check-in. Coordinates
 * are in the viewer's scene space (metres, Y up, body centred at the origin,
 * facing +Z), so the staff viewer can drop the same pin on the same model.
 */
export type BodyPin = {
  model: "female" | "male";
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
};

const KEYS = ["x", "y", "z", "nx", "ny", "nz"] as const;

/** Returns a clean pin, or null when the value is missing or not a valid pin. */
export function parseBodyPin(value: unknown): BodyPin | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.model !== "female" && record.model !== "male") return null;
  const pin: Partial<BodyPin> = { model: record.model };
  for (const key of KEYS) {
    const n = record[key];
    // The scene is about 1.8 m tall; anything outside ±2 m is not on the body.
    if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 2) return null;
    pin[key] = Math.round(n * 10000) / 10000;
  }
  return pin as BodyPin;
}
