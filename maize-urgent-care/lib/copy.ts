/** Patient-facing ESI copy from SPEC.md. Not a diagnosis. */
export const ESI_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Immediate — you'll be seen right away",
  2: "Very soon",
  3: "Soon",
  4: "Please have a seat",
  5: "Standard visit",
};

export const DISCLAIMER =
  "This is not a diagnosis. If this is an emergency call 911.";

export function esiLabel(level: 1 | 2 | 3 | 4 | 5): string {
  return ESI_LABELS[level];
}
