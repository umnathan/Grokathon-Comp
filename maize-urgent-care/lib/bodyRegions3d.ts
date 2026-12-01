/**
 * Maps a point on the MakeHuman body STLs (public/models/body-*.stl) to the
 * same region ids the check-in form, triage, and staff board already use.
 *
 * Model space: millimetres, Z up, feet at z≈0, the body faces +Y, and the
 * patient's right side is +X. Both models stand in an A-pose, so arms are
 * separated from the torso below the armpit. Landmarks are fractions of the
 * model height, so the same rules fit the female and male models.
 */
export type Vec3 = { x: number; y: number; z: number };

/** Regions seen from behind. Everything else counts as front. */
export const BACK_REGIONS = new Set(["upper-back", "mid-back", "lower-back", "buttocks"]);

export function classifyBodyPoint(p: Vec3, normal: Vec3, height: number): string {
  const h = p.z / height;
  const ax = Math.abs(p.x) / height;
  const side = p.x >= 0 ? "right" : "left";
  const front = normal.y >= 0;

  // Head and neck.
  if (h >= 0.868) {
    if (h < 0.972 && normal.y > 0.3 && ax < 0.05) return "face";
    return "head";
  }
  if (h >= 0.825 && ax < 0.05) return "neck";

  // Arms: in the A-pose they leave the torso below the armpit.
  const armpit = 0.745;
  const isArm =
    (h < armpit && h > 0.47 && ax > 0.112) ||
    (h >= armpit && h < 0.825 && ax > 0.098);
  if (isArm) {
    // Project onto the shoulder → fingertip axis.
    const sx = 0.1, sz = 0.805, ex = 0.325, ez = 0.525;
    const dx = ex - sx, dz = ez - sz;
    const t = ((ax - sx) * dx + (h - sz) * dz) / (dx * dx + dz * dz);
    if (t < 0.1) return `${side}-shoulder`;
    if (t < 0.4) return `${side}-upper-arm`;
    if (t < 0.5) return `${side}-elbow`;
    if (t < 0.73) return `${side}-forearm`;
    if (t < 0.8) return `${side}-wrist`;
    return `${side}-hand`;
  }
  if (h >= 0.79 && ax > 0.075) return `${side}-shoulder`;

  // Torso.
  if (h >= 0.535) {
    if (!front) {
      if (h >= 0.7) return "upper-back";
      if (h >= 0.62) return "mid-back";
      return "lower-back";
    }
    if (h >= 0.7) return "chest";
    const lateral = ax > 0.045 || Math.abs(normal.x) > 0.55;
    if (h >= 0.62) return lateral ? `${side}-upper-abdomen` : "upper-abdomen";
    if (h >= 0.565) return lateral ? `${side}-lower-abdomen` : "lower-abdomen";
    return ax > 0.07 ? `${side}-hip` : "pelvis";
  }

  // Hips, pelvis, and buttocks down to the crotch.
  if (h >= 0.47) {
    if (ax > 0.07 && Math.abs(normal.x) > 0.5) return `${side}-hip`;
    if (!front) return "buttocks";
    return ax > 0.075 ? `${side}-hip` : "pelvis";
  }

  // Legs.
  if (h >= 0.3) return `${side}-thigh`;
  if (h >= 0.255) return `${side}-knee`;
  if (h >= 0.065) return `${side}-lower-leg`;
  if (h >= 0.038 && normal.y < 0.6) return `${side}-ankle`;
  return `${side}-foot`;
}
