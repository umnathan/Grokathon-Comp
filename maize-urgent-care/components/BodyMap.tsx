"use client";

type Region = { id: string; label: string; d: string };

const FRONT: Region[] = [
  { id: "head", label: "Head", d: "M100 18c16 0 28 14 28 32s-12 30-28 30-28-12-28-30S84 18 100 18z" },
  { id: "neck", label: "Neck", d: "M88 76h24v18H88z" },
  { id: "chest", label: "Chest", d: "M62 96h76c6 18 6 36 0 52H62c-6-16-6-34 0-52z" },
  { id: "abs", label: "Abdomen", d: "M68 150h64c4 16 4 30 0 44H68c-4-14-4-28 0-44z" },
  { id: "right-arm", label: "Right arm", d: "M58 100c-14 8-24 28-28 58-2 16 4 20 12 16 10-18 16-40 18-62 2-8 2-16-2-12z" },
  { id: "left-arm", label: "Left arm", d: "M142 100c14 8 24 28 28 58 2 16-4 20-12 16-10-18-16-40-18-62-2-8-2-16 2-12z" },
  { id: "right-knee", label: "Right knee", d: "M74 250c-6 18-8 40-6 62 8 4 18 2 22-8 4-20 4-40 0-54-4-6-10-6-16 0z" },
  { id: "left-knee", label: "Left knee", d: "M126 250c6 18 8 40 6 62-8 4-18 2-22-8-4-20-4-40 0-54 4-6 10-6 16 0z" },
];

const BACK: Region[] = [
  { id: "head", label: "Head", d: "M100 18c16 0 28 14 28 32s-12 30-28 30-28-12-28-30S84 18 100 18z" },
  { id: "neck", label: "Neck", d: "M88 76h24v18H88z" },
  { id: "upper-back", label: "Upper back", d: "M62 96h76c6 16 6 32 0 48H62c-6-16-6-32 0-48z" },
  { id: "lower-back", label: "Lower back", d: "M68 146h64c4 16 4 28 0 42H68c-4-14-4-26 0-42z" },
  { id: "right-arm", label: "Right arm", d: "M58 100c-14 8-24 28-28 58-2 16 4 20 12 16 10-18 16-40 18-62 2-8 2-16-2-12z" },
  { id: "left-arm", label: "Left arm", d: "M142 100c14 8 24 28 28 58 2 16-4 20-12 16-10-18-16-40-18-62-2-8-2-16 2-12z" },
];

export function BodyMap({
  view,
  selected,
  onSelect,
}: {
  view: "front" | "back";
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const regions = view === "front" ? FRONT : BACK;
  return (
    <div>
      <svg viewBox="0 0 200 340" className="mx-auto h-80 w-full max-w-[220px]" role="img" aria-label={`${view} body map`}>
        <rect x="0" y="0" width="200" height="340" fill="transparent" />
        {regions.map((region) => {
          const active = selected === region.id;
          return (
            <path
              key={region.id}
              d={region.d}
              role="button"
              tabIndex={0}
              aria-label={region.label}
              aria-pressed={active}
              onClick={() => onSelect(region.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(region.id);
                }
              }}
              fill={active ? "#FFCB05" : "#F4EFE4"}
              stroke="#00274C"
              strokeWidth={active ? 3 : 1.5}
              className="cursor-pointer outline-none"
            />
          );
        })}
      </svg>
      <div className="mt-3 flex flex-wrap gap-2">
        {regions.map((region) => {
          const active = selected === region.id;
          return (
            <button
              key={region.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(region.id)}
              className={`rounded-full border px-3 py-1 text-sm ${
                active
                  ? "border-[#00274C] bg-[#FFCB05] font-semibold text-[#00274C]"
                  : "border-[#00274C]/20 bg-white text-[#00274C]"
              }`}
            >
              {region.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
