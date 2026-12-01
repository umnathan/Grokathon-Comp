export const CARE_FOCUS = {
  general: "General care",
  pediatric: "Pediatric care",
  injury: "Injury care",
} as const;

export type CareFocus = keyof typeof CARE_FOCUS;

export function isCareFocus(value: unknown): value is CareFocus {
  return typeof value === "string" && Object.hasOwn(CARE_FOCUS, value);
}
