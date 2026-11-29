import type { Area } from "./ports";

/** An empty grid space the view seals once the area pack is empty: a stone block on each side that faces an open doorway. */
export interface Seal {
  level: number;
  col: number;
  row: number;
  exits: string; // the sealed sides, canonical N,E,S,W order
}

const STEP: Record<string, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }; // row grows southward
const OPPOSITE: Record<string, string> = { N: "S", E: "W", S: "N", W: "E" };
const NESW = "NESW";

export const sealKey = (s: { level: number; col: number; row: number }): string => `${s.level},${s.col},${s.row}`;

/**
 * Where the sealing cards go (docs/requirements/sealed-dead-ends). Visual only: once the area pack is empty the engine already refuses a
 * move into empty space, so every open doorway of a face-up tile that leads into an empty space is sealed by a card in that space. A
 * face-down tile (a dead end, or a Spell's unentered replacement) is skipped, as its doorways are hidden; so is earthquake rubble, which no
 * one can pass. Stairs are left as they are. Ordered deepest level first, then north to south and west to east: the order the cave is
 * sealed in. Empty while any card is left (a Spell can put one back).
 */
export function sealedSpaces(areas: readonly Area[], deckLeft: number): Seal[] {
  if (deckLeft > 0) return [];
  const placed = new Set(areas.map(sealKey));
  const seals = new Map<string, Seal>();
  for (const a of areas) {
    if (a.faceDown || a.destroyed) continue;
    for (const d of a.exits) {
      const step = STEP[d];
      if (!step) continue;
      const at = { level: a.level, col: a.col + step[0], row: a.row + step[1] };
      const k = sealKey(at);
      if (placed.has(k)) continue;
      const s = seals.get(k) ?? { ...at, exits: "" };
      s.exits += OPPOSITE[d];
      seals.set(k, s);
    }
  }
  return [...seals.values()]
    .map((s) => ({ ...s, exits: [...NESW].filter((d) => s.exits.includes(d)).join("") }))
    .sort((a, b) => b.level - a.level || a.row - b.row || a.col - b.col);
}
