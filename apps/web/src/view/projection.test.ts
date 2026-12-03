import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AssetManifest } from "@sorcerers-cave/assets";
import { newGame, packCoord, AREA_CARDS, EXT_AREA_CARDS, SPECIAL_CANONICAL_CARD, AREA_TILE_CANONICAL_CARD, type GameState, type PlacedArea } from "@sorcerers-cave/engine";
import { parseManifest, type TileArt, type CardArt } from "../data/manifest";
import { MISSING_TILE_ID, MissingTileArtError, setStrictTileArt } from "./missingTile";
import { projectArea, encodeWorkingSet, areaKey, tileForCard, laneCards, withStatueForRuby, type ArtTables } from "./projection";

let art: ArtTables;
beforeAll(() => {
  const m = JSON.parse(readFileSync(resolve(process.cwd(), "../../docs/assets/manifest.json"), "utf8")) as AssetManifest;
  const { tiles, cards } = parseManifest(m);
  art = { tiles, cards };
});

const area = (over: Partial<PlacedArea>): PlacedArea => ({
  card: 175, coord: packCoord(1, 50, 50), faceUp: true, visited: false, contents: [], flags: 0, indiffCount: 0, ...over,
});

describe("projectArea", () => {
  it("shows treasure dropped into a Deep Pool on the area's floor", () => {
    const state = newGame(1, [0]);
    const pool = area({ dropped: [1, 2] }); // Gold + Gems jettisoned into the pool
    const a = projectArea(pool, 0, state, art);
    expect(a.treasure.map((c) => c.entityId).sort()).toEqual(["1", "2"]);
  });

  it("shows a permanent hazard scar (Earthquake marker) on the tile", () => {
    const state = newGame(1, [0]);
    const scarred = area({ markers: [300 + 2] }); // Earthquake (hazard id 2)
    const a = projectArea(scarred, 0, state, art);
    expect(a.hazards.some((c) => c.category === "hazard")).toBe(true);
  });

  // Mutiny fires on the tile the party is standing on, so for that moment the live hazard card and its
  // persisted marker are both on the floor — it must still render as one card, and keep rendering once
  // the live working set is gone (the party has moved on).
  it("shows a Mutiny marker once while its live card is also on screen, and after it is gone", () => {
    const state = newGame(1, [0]);
    const MUTINY = 300 + 0; // Mutiny (hazard id 0)
    const pa = area({ markers: [MUTINY] });
    const live = projectArea(pa, 0, state, art, [MUTINY]);
    expect(live.hazards).toHaveLength(1);
    const later = projectArea(pa, 0, state, art, []);
    expect(later.hazards).toHaveLength(1);
    const away = projectArea(pa, 0, state, art);
    expect(away.hazards).toHaveLength(1);
  });

  it("still shows every marker when the live set holds a different card", () => {
    const state = newGame(1, [0]);
    const pa = area({ markers: [300 + 0, 300 + 2] }); // Mutiny + Earthquake scars
    const a = projectArea(pa, 0, state, art, [300 + 4]); // a different live hazard
    expect(a.hazards).toHaveLength(3);
  });

  it("projects the gateway with resolved art and view coords", () => {
    const state = newGame(1, [0]);
    const a = projectArea(state.areas[0]!, 0, state, art);
    expect(a.level).toBe(1);
    expect(a.col).toBe(50);
    expect(a.row).toBe(50);
    expect(a.special).toBe("gateway");
    expect(a.up).toBe(true);            // gateway card 175 has stairUp
    expect(a.exits).toBe("NESW");
    expect(typeof a.tileId).toBe("string");
    expect([0, 90, 180, 270]).toContain(a.rot);
    expect(a.party).toBe(true);          // party stands on the gateway
  });

  it("marks faceDown and party correctly", () => {
    const state = newGame(1, [0]);
    const down = projectArea(area({ faceUp: false, coord: packCoord(2, 50, 50) }), 5, state, art);
    expect(down.faceDown).toBe(true);
    expect(down.party).toBe(false);      // idx 5 !== partyArea 0
    expect(down.level).toBe(2);
  });

  it("flags an earthquake-collapsed area as destroyed", () => {
    const state = newGame(1, [0]);
    expect(projectArea(area({}), 0, state, art).destroyed).toBe(false);
    expect(projectArea(area({ flags: 4 }), 1, state, art).destroyed).toBe(true); // AF_DESTROYED
  });

  it("exposes a mirrored return-stair + secret-door marker so the renderer can draw the connector", () => {
    const state = newGame(1, [0]);
    // A tile that gained a mirrored stair-down on an up-move into it (card 31 NSEWC | 64 stair-down),
    // flagged mirroredStairs=64 with the second secret-door marker.
    const mirrored = area({ card: 31 | 64, coord: packCoord(1, 50, 49), mirroredStairs: 64, secretDoor: 1 });
    const a = projectArea(mirrored, 1, state, art);
    // The stair connector and marker are driven by these ports, not by tile art.
    expect(a.down).toBe(true);       // rebuildStairs draws a connector to the area below
    expect(a.up).toBe(false);
    expect(a.secretDoor).toBe(1);    // rebuildSecretDoors lays the lettered marker
    expect(a.secretStairs).toEqual(["D"]); // only that stair's marker goes beside the door (issue #146)
    // The mirrored stair is a connectivity link, not printed art (SC-6.1-16): tile selection ignores it,
    // so the chosen tile is the same as the un-mirrored chamber's.
    const plain = projectArea(area({ card: 31, coord: packCoord(1, 50, 49) }), 1, state, art);
    expect(a.tileId).toBe(plain.tileId);
    expect(a.rot).toBe(plain.rot);
  });

  it("projects persisted floor contents into typed card lanes", () => {
    const state = newGame(1, [0]);
    // a chamber tile (bit16) with a creature (Dragon id10), a treasure (Magic Sword id3 = artifact), a hazard (id0)
    const a = projectArea(area({ card: 31, contents: [100 + 10, 200 + 3, 300 + 0] }), 1, state, art);
    expect(a.strangers.map((c) => c.name)).toContain("Dragon");
    expect(a.treasure.find((c) => c.name === "Magic Sword")?.category).toBe("artifact");
    expect(a.hazards.length).toBe(1);
    // unique ids even for repeats
    const dup = projectArea(area({ card: 31, contents: [100 + 10, 100 + 10] }), 1, state, art);
    expect(new Set(dup.strangers.map((c) => c.id)).size).toBe(2);
    // …each duplicate shows its OWN card art (the manifest has 3 distinct Dragon images)
    expect(dup.strangers[0]!.file).not.toBe(dup.strangers[1]!.file);
    expect(new Set(dup.strangers.map((c) => c.file)).size).toBe(2);
  });

  it("holding the Charmed Flute does not put a Dragon to sleep: only playing it does", () => {
    const state = newGame(1, [0]); // partyArea 0
    state.party[0]!.treasure = [12]; // Charmed Flute held
    state.phase = "encounter";
    state.strangers = [10];
    const here = projectArea(area({ card: 31, contents: [] }), 0, state, art, [100 + 10]).strangers[0]!;
    expect(here.asleep).toBe(false); // met, awake, Flute in the bag
    state.strangers = []; state.lulled = [10]; // the player played the Flute
    const lulled = projectArea(area({ card: 31, contents: [] }), 0, state, art, [100 + 10]).strangers[0]!;
    expect(lulled.asleep).toBe(true);
    state.phase = "explore"; state.lulled = []; // chamber played out: the Dragon is parked on the tile, still lulled for this visit
    const parked = projectArea(area({ card: 31, contents: [100 + 10] }), 0, state, art).strangers[0]!;
    expect(parked.asleep).toBe(true);
    const elsewhere = projectArea(area({ card: 31, contents: [100 + 10] }), 1, state, art).strangers[0]!;
    expect(elsewhere.asleep).toBe(false); // another tile: awake
  });
});

describe("encodeWorkingSet", () => {
  it("encodes the live working set to 100/200/300 codes", () => {
    const s = { strangers: [10, 5], treasures: [3], hazards: [0] } as unknown as GameState;
    expect(encodeWorkingSet(s)).toEqual([110, 105, 203, 300]);
  });

  it("encodes live Gallery statues to 500+id codes (SC-EXT-10, carry-forward)", () => {
    const s = { strangers: [], treasures: [], hazards: [], statues: [18, 20] } as unknown as GameState;
    expect(encodeWorkingSet(s)).toEqual([518, 520]);
  });
});

describe("extension kit specials (Part 2 US-02..07)", () => {
  const specialKeys = ["chasm", "bell-rope", "lair", "whirlpool", "gallery", "well"];

  it.each([
    [6, "chasm", "The Chasm"],
    [7, "bell-rope", "The Bell Rope"],
    [8, "lair", "The Lair"],
    [9, "whirlpool", "The Whirlpool"],
    [10, "gallery", "The Gallery"],
    [11, "well", "The Well"],
  ])("resolves special code %i to '%s' art key and display name %s", (code, key, displayName) => {
    const state = newGame(1, [0]);
    // A chamber (bit16) card whose special nibble is `code` — bits 7-10 (mask 15, SC-EXT-1 width).
    const a = projectArea(area({ card: 16 | (code << 7) }), 0, state, art);
    expect(a.special).toBe(key);
    expect(a.name).toBe(displayName);
    expect(specialKeys).toContain(a.special);
  });

  it("projects a Gallery statue (500+id) as a stone creature card", () => {
    const state = newGame(1, [0]);
    const a = projectArea(area({ card: 31, contents: [500 + 18] }), 0, state, art); // Witch, stoned
    expect(a.strangers).toHaveLength(1);
    expect(a.strangers[0]!.stone).toBe(true);
    expect(a.strangers[0]!.asleep).toBe(false); // distinct overlay from Lotus Dust sleep
    expect(a.strangers[0]!.entityId).toBe("18");
  });

  it("categorizes a kit artifact as 'artifact', not 'treasure' (found via the manual smoke test)", () => {
    const state = newGame(1, [0]);
    // Magic Axe (kit treasure 17, an artifact) — the base-only TREASURES table lookup used to miss
    // every kit id and silently fall back to the plain "treasure" category.
    const a = projectArea(area({ card: 31, contents: [200 + 17] }), 0, state, art);
    expect(a.treasure[0]!.category).toBe("artifact");
    // A kit heavy treasure (Idol, 18) correctly stays "treasure" (not an artifact).
    const idol = projectArea(area({ card: 31, contents: [200 + 18] }), 0, state, art);
    expect(idol.treasure[0]!.category).toBe("treasure");
  });

  it("shows a parked Crypt lurking on its floor as the Crypt/Gems card (SC-EXT-13, design US-08)", () => {
    const state = { ...newGame(1, [0]), cryptCoord: 12345 } as unknown as GameState;
    const parked = projectArea(area({ coord: 12345 }), 1, state, art);
    expect(parked.treasure.some((c) => c.entityId === "21")).toBe(true);
    // A different area — the crypt doesn't lurk everywhere.
    const elsewhere = projectArea(area({ coord: 99999 }), 1, state, art);
    expect(elsewhere.treasure.some((c) => c.entityId === "21")).toBe(false);
    // Once resolved (cryptCoord cleared, whatever the roll), it no longer lurks.
    const resolved = { ...state, cryptCoord: undefined } as unknown as GameState;
    expect(projectArea(area({ coord: 12345 }), 1, resolved, art).treasure).toHaveLength(0);
  });

  it("renders a Spell-remapped (AF_UNRESOLVED) area face-down even though faceUp is true (SC-EXT-28)", () => {
    const state = newGame(1, [0]);
    const remapped = area({ faceUp: true, visited: false, flags: 16 }); // AF_UNRESOLVED = 16
    expect(projectArea(remapped, 1, state, art).faceDown).toBe(true);
    expect(projectArea(remapped, 1, state, art).unresolved).toBe(true); // lets the view tell it from a same-shaped tile it replaced
    // Once resolved (the flag cleared on a genuine forward entry), it renders normally again.
    const resolved = area({ faceUp: true, visited: true, flags: 0 });
    expect(projectArea(resolved, 1, state, art).faceDown).toBe(false);
    expect(projectArea(resolved, 1, state, art).unresolved).toBe(false);
  });
});

describe("areaKey", () => {
  it("keys by level,col,row", () => {
    expect(areaKey(2, 51, 49)).toBe("2,51,49");
  });
});

describe("tileForCard (the Sibyl's look shows the tile a card is)", () => {
  it("finds the art for a plain tunnel by its exits", () => {
    const t = tileForCard(5, art.tiles); // N + S
    expect(t).not.toBeNull();
    expect(t!.exits).toBe("NS");
    expect(t!.type).toBe("tunnel");
  });

  it("finds a special's art, and returns null for a card with no art", () => {
    expect(tileForCard((3 << 7) | 31, art.tiles)?.special).toBe("viper-pit"); // Viper Pit, NESW chamber
    expect(tileForCard(0, art.tiles)).toBeNull(); // no exits at all
  });
});

// The fog card laid on a dead end shows its doorway on the side that faces the party that tried it.
describe("projectArea fogStubs", () => {
  const N = 1, E = 2, S = 4, W = 8; // doorway bits on a card
  const at = (x: number, y: number) => packCoord(1, x, y);
  const stubsBeyond = (tried: number, dx: number, dy: number): string | undefined => {
    const state = newGame(1, [0]);
    const party = area({ coord: at(50, 50), visited: true, deadDoors: tried });
    const dead = area({ card: 3, coord: at(50 + dx, 50 + dy), faceUp: false });
    state.areas = [party, dead]; state.partyArea = 0;
    return projectArea(dead, 1, state, art).fogStubs;
  };

  it("sits on the south side of a dead end tried by going north, and likewise for each way", () => {
    expect(stubsBeyond(N, 0, -1)).toBe("S");
    expect(stubsBeyond(E, 1, 0)).toBe("W");
    expect(stubsBeyond(S, 0, 1)).toBe("N");
    expect(stubsBeyond(W, -1, 0)).toBe("E");
  });

  it("ignores the dead end's own printed doorways", () => {
    const state = newGame(1, [0]);
    const party = area({ coord: at(50, 50), visited: true, deadDoors: N });
    const dead = area({ card: 15, coord: at(50, 49), faceUp: false }); // printed with all four doorways
    state.areas = [party, dead]; state.partyArea = 0;
    expect(projectArea(dead, 1, state, art).fogStubs).toBe("S");
  });

  it("has one stub for each party side whose doorway into it was tried, and none for a tile nobody tried", () => {
    const state = newGame(1, [0]);
    const dead = area({ card: 3, coord: at(50, 49), faceUp: false });
    const south = area({ coord: at(50, 50), visited: true, deadDoors: N });
    const west = area({ coord: at(49, 49), visited: true, deadDoors: E });
    state.areas = [south, west, dead]; state.partyArea = 0;
    expect(projectArea(dead, 2, state, art).fogStubs).toBe("SW");
    state.areas = [dead]; state.partyArea = 0;
    expect(projectArea(dead, 0, state, art).fogStubs).toBe("");
  });
});

describe("laneCards: the leader comes first", () => {
  it("puts the group's leader (the engine's findLeader) at the head of the strangers, whatever the draw order", () => {
    const DWARF = 7, OGRE = 2, WIZARD = 8;   // leadership: Wizard › Ogre › Dwarf
    const { strangers } = laneCards([100 + DWARF, 100 + OGRE, 100 + WIZARD, 100 + DWARF], art.cards);
    expect(strangers.map((c) => c.entityId)).toEqual([String(WIZARD), String(OGRE), String(DWARF), String(DWARF)]);
  });

  it("keeps the draw order between equals and leaves the treasure lane alone", () => {
    const { strangers, treasure } = laneCards([100, 101, 200, 201], art.cards);   // Hero and W-Hero rank equally
    expect(strangers.map((c) => c.entityId)).toEqual(["0", "1"]);
    expect(treasure.map((c) => c.entityId)).toEqual(["0", "1"]);
  });
});

describe("the guarded Lost Ruby (GitHub #59)", () => {
  const base = { rubyFreed: undefined } as unknown as import("@sorcerers-cave/engine").GameState;
  it("is shown as the Lost Ruby Statue creature card, not as a treasure, until the Statue is beaten", () => {
    const guarded = { ...base, variants: { combatRevision: true, statueFight: true } } as typeof base;
    expect(withStatueForRuby([211, 205], guarded)).toEqual([123, 205]);
    expect(withStatueForRuby([211], { ...guarded, rubyFreed: true })).toEqual([211]);
  });
  it("keeps its own treasure card in a game without the Statue fight", () => {
    expect(withStatueForRuby([211], { ...base, variants: { combatRevision: true } } as typeof base)).toEqual([211]);
  });
});

// A card with no tile art is a bug, never a corridor to pretend with (issue #120: a Spell re-queued a card with an added stair, which the
// renderer drew as the first tile in the manifest).
describe("missing tile art is loud", () => {
  const UNPRINTED = 103; // north, east, south and both stairs: no such tile, and no such card in the deck

  it("every card the deck can hold, and every special's canonical card, has art", () => {
    const cards = new Set<number>([...AREA_CARDS, ...EXT_AREA_CARDS, ...Object.values(SPECIAL_CANONICAL_CARD)]);
    expect([...cards].filter((c) => !tileForCard(c, art.tiles))).toEqual([]);
  });

  it("every Test Mode plain-tile card has art, except the one known gap (an east-west tunnel with an up stair, 42, which no printed tile shows)", () => {
    const missing = Object.values(AREA_TILE_CANONICAL_CARD).filter((c) => !tileForCard(c, art.tiles));
    expect(missing).toEqual([42]);
  });

  it("throws MissingTileArtError when strict (as in every test)", () => {
    expect(() => projectArea(area({ card: UNPRINTED }), 0, newGame(1, [0]), art)).toThrow(MissingTileArtError);
  });

  describe("in the app (not strict)", () => {
    beforeAll(() => setStrictTileArt(false));
    afterAll(() => setStrictTileArt(true));

    it("draws the placeholder and says which card had no art, never the first tile of the manifest", () => {
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const a = projectArea(area({ card: UNPRINTED }), 0, newGame(1, [0]), art);
      expect(a.tileId).toBe(MISSING_TILE_ID);
      expect(a.tileId).not.toBe(art.tiles[0]!.tileId);
      expect(a.missingArt).toMatch(/card 103.*exits NES.*stair up.*stair down/);
      expect(err).toHaveBeenCalledWith(expect.stringContaining("No tile art matches"));
      err.mockRestore();
    });

    it("leaves a real card alone", () => {
      const a = projectArea(area({ card: 7 }), 0, newGame(1, [0]), art);
      expect(a.tileId).not.toBe(MISSING_TILE_ID);
      expect(a.missingArt).toBeUndefined();
    });
  });
});
