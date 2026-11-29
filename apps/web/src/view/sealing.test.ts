import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Area } from "./ports";
import { sealedSpaces } from "./sealing";
import { parseManifest, resolveSeal } from "../data/manifest";

const tile = (level: number, col: number, row: number, exits: string, over: Partial<Area> = {}): Area => ({
  tileId: "t", rot: 0, level, col, row, exits, type: "tunnel", up: false, down: false, special: null, name: "Tunnel", party: false,
  visited: true, faceDown: false, destroyed: false, secretDoor: null, strangers: [], treasure: [], hazards: [], ...over,
});

describe("sealedSpaces", () => {
  it("seals nothing while a card is left in the pack", () => {
    expect(sealedSpaces([tile(1, 0, 0, "NESW")], 1)).toEqual([]);
  });

  it("puts a seal in each empty space an open doorway leads into, blocked on the side facing it", () => {
    expect(sealedSpaces([tile(1, 0, 0, "NE")], 0)).toEqual([
      { level: 1, col: 0, row: -1, exits: "S" }, // north of the tile: its south side faces the doorway
      { level: 1, col: 1, row: 0, exits: "W" },
    ]);
  });

  it("joins the doorways around one empty space into one card, sides in N,E,S,W order", () => {
    // a ring of tiles around (1,1) on level 2, each opening onto it
    const areas = [tile(2, 1, 0, "S"), tile(2, 2, 1, "W"), tile(2, 1, 2, "N"), tile(2, 0, 1, "E")];
    expect(sealedSpaces(areas, 0)).toEqual([{ level: 2, col: 1, row: 1, exits: "NESW" }]);
  });

  it("leaves doorways into laid tiles alone, and skips face-down tiles and rubble", () => {
    const areas = [
      tile(1, 0, 0, "E"), tile(1, 1, 0, "W"),         // joined to each other: nothing to seal
      tile(1, 5, 5, "N", { faceDown: true }),          // a dead end, face down: its doorways are hidden
      tile(1, 7, 7, "N", { destroyed: true }),         // earthquake rubble
    ];
    expect(sealedSpaces(areas, 0)).toEqual([]);
  });

  it("orders the seals from the deepest level up, then north to south and west to east", () => {
    const areas = [tile(1, 0, 0, "S"), tile(3, 0, 0, "E"), tile(2, 0, 0, "N"), tile(3, 4, -2, "W")];
    expect(sealedSpaces(areas, 0).map((s) => `${s.level}:${s.col},${s.row}`)).toEqual(["3:3,-2", "3:1,0", "2:0,-1", "1:0,1"]);
  });
});

describe("the sealing cards in the asset manifest", () => {
  const manifest = JSON.parse(readFileSync(resolve(__dirname, "../../../../docs/assets/manifest.json"), "utf8"));
  const { sealedEnds } = parseManifest(manifest);

  it("has a card for every one of the 15 combinations of sides", () => {
    const sides = ["N", "E", "S", "W"];
    const combos = Array.from({ length: 15 }, (_, i) => sides.filter((_, b) => (i + 1) & (1 << b)).join(""));
    for (const c of combos) expect(resolveSeal(c, sealedEnds)?.file, c).toMatch(/\/dead-ends\/DEAD-[NESW]+-SEALED\.jpg$/);
    expect(resolveSeal("WSEN", sealedEnds)?.file).toMatch(/DEAD-NEWS-SEALED\.jpg$/);
  });

  it("names files that exist", () => {
    for (const s of sealedEnds) expect(() => readFileSync(resolve(__dirname, "../../../../docs/assets/dead-ends", s.file.split("/").pop()!))).not.toThrow();
  });
});
