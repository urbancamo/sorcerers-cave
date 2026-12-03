// ALL_TREASURES (not the base-only TREASURES): a kit-on game's floor lanes can hold a kit treasure
// (15-21) — the base table's lookup miss silently misclassified every kit ARTIFACT (Elixir, Holy
// Water, Magic Axe, Scroll, Magic Shield) as a plain "treasure" category card (wrong border tint,
// wrong bucket wherever a consumer branches on `card.category === "artifact"`) — found live via the
// Task 16 manual smoke test (a drawn Magic Axe showed category "treasure").
import {
  decodeArea, openCard, unpackCoord, ALL_CREATURES, ALL_TREASURES, AF_DESTROYED, AF_UNRESOLVED, getSubLocation,
  targetCoord, doorBit, DIR_N, DIR_E, DIR_S, DIR_W, C_STATUE, type GameState, type PlacedArea,
} from "@sorcerers-cave/engine";
import { resolveTile, resolveCardVariant, normExits, type TileArt, type CardArt, type Rot } from "../data/manifest";
import type { Area, Card } from "./ports";
import { MISSING_TILE_ID, reportMissingTileArt } from "./missingTile";

export interface ArtTables { tiles: TileArt[]; cards: CardArt[]; }

/** engine special int -> ports/manifest special key. Indices 6-11 are the extension kit's six
 *  special areas (design §1.2/Part 2 US-02..07); their manifest `special` strings are verified
 *  against `docs/assets/manifest.json`'s `tilesExtension` entries (carry-forward from Task 5). */
const SPECIAL: (string | null)[] = [
  null, "gateway", "deep-pool", "viper-pit", "tomb-of-kings", "great-hall",
  "chasm", "bell-rope", "lair", "whirlpool", "gallery", "well",
];

export const areaKey = (level: number, col: number, row: number): string => `${level},${col},${row}`;

const DIR_NUM_TO_LETTER: Record<number, 'N' | 'E' | 'S' | 'W'> = { [DIR_N]: 'N', [DIR_E]: 'E', [DIR_S]: 'S', [DIR_W]: 'W' };

/** The Lost Ruby is set in the Statue's forehead (Peter, GitHub #59): until the Statue is beaten it is part of the Statue and is not shown
 *  as a treasure of its own — the Lost Ruby Statue creature card stands on the floor in its place. Only in games that fight the Statue
 *  as a party (`variants.statueFight`); in older games the Ruby keeps its own card. */
const T_LOST_RUBY = 11;
export const rubyIsGuarded = (state: GameState): boolean => !state.rubyFreed && !!state.variants?.combatRevision && !!state.variants.statueFight;
export const withStatueForRuby = (codes: number[], state: GameState): number[] =>
  rubyIsGuarded(state) ? codes.map((c) => (c === 200 + T_LOST_RUBY ? 100 + C_STATUE : c)) : codes;

/** Encode the live chamber working set into persisted-content codes (100+cid / 200+tid / 300+hid). */
export function encodeWorkingSet(state: GameState): number[] {
  return [
    ...state.strangers.map((id) => 100 + id),
    ...state.treasures.map((id) => 200 + id),
    ...state.hazards.map((id) => 300 + id),
    ...(state.sleeping ?? []).map((id) => 400 + id),
    // Extension kit (SC-EXT-10, design US-06): Gallery statues in the party's LIVE chamber working
    // set — carry-forward from Task 5/7 (this branch was missing, so live statues rendered as
    // nothing until the party moved on and the persisted 500+id codes took over, reduce.ts:74).
    ...(state.statues ?? []).map((id) => 500 + id),
    ...(state.lulled ?? []).map((id) => 100 + id), // flute-lulled Dragons; rendered asleep via the dragonsAsleep flag
  ];
}

function decodeTopology(card: number) {
  const d = decodeArea(card);
  const exits = normExits((d.n ? "N" : "") + (d.e ? "E" : "") + (d.s ? "S" : "") + (d.w ? "W" : ""));
  return { d, exits, special: SPECIAL[d.special] ?? null };
}

/** The tile artwork for an engine area-card value, matched by its printed doorways, stairs and special
 *  (the same match `projectArea` makes). Null when the manifest has no art for it. Used by the Sibyl's
 *  look to show the card she reveals. */
export function tileForCard(card: number, tiles: TileArt[]): TileArt | null {
  const { d, exits, special } = decodeTopology(card);
  const hit = resolveTile({ exits, stairUp: d.stairUp, stairDown: d.stairDown, special, isChamber: d.chamber }, tiles);
  return hit ? tiles.find((t) => t.tileId === hit.tileId) ?? null : null;
}

export function laneCards(
  codes: readonly number[], cards: CardArt[], sleepingDragons: number | boolean = 0,
): { strangers: Card[]; treasure: Card[]; hazards: Card[] } {
  const strangers: Card[] = [], treasure: Card[] = [], hazards: Card[] = [];
  const seen = new Map<string, number>();
  // The last N Dragon codes sleep (`true` = all): a lulled Dragon is listed after the awake ones in the working set.
  let awakeLeft = typeof sleepingDragons === "boolean" ? (sleepingDragons ? 0 : Infinity) : codes.filter((c) => c === 110).length - sleepingDragons;
  for (const code of codes) {
    const stone = code >= 500; // 500+cid = a Gallery statue (SC-EXT-10) — inert, stone scenery
    const lotusAsleep = !stone && code >= 400; // 400+cid = a creature put to sleep by Lotus Dust (permanent)
    const kind = stone || lotusAsleep ? "creature" : code >= 300 ? "hazard" : code >= 200 ? "treasure" : "creature";
    const entityId = stone ? code - 500 : lotusAsleep ? code - 400 : code >= 300 ? code - 300 : code >= 200 ? code - 200 : code - 100;
    // A Dragon (id 10) sleeps only once the player has played the Charmed Flute on it (see `lulled`).
    const isDragon = code === 110;
    const dragonAsleep = isDragon && awakeLeft-- <= 0;
    const asleep = lotusAsleep || dragonAsleep;
    // The nth copy of an entity in this lane gets the nth physical card's art, so duplicates (e.g.
    // two Men, several Dragons) each show their own illustration instead of all sharing the first.
    const occKey = `${kind}-${entityId}`;
    const n = seen.get(occKey) ?? 0; seen.set(occKey, n + 1);
    const art = resolveCardVariant(kind, entityId, n, cards);
    const baseId = art?.cardId ?? `${kind}-${entityId}#${n}`;
    const category: Card["category"] =
      kind === "creature" ? "creature"
      : kind === "hazard" ? "hazard"
      : ALL_TREASURES[entityId]?.kind === "artifact" ? "artifact" : "treasure";
    const card: Card = {
      id: `${baseId}#${n}` + (asleep ? "·z" : stone ? "·s" : ""),
      name: art?.name ?? `${kind} ${entityId}`,
      category,
      entityId: String(entityId),
      file: art?.file ?? "",
      asleep,
      stone,
    };
    if (kind === "creature") strangers.push(card);
    else if (kind === "hazard") hazards.push(card);
    else treasure.push(card);
  }
  // The leader (the stranger whose reaction the group follows, as the engine's findLeader picks) comes first: it is the card shown on
  // top of the pile and magnified. Stable, so equals keep their draw order; statues are scenery and never lead.
  const rank = (c: Card): number => (c.stone ? -1 : ALL_CREATURES[Number(c.entityId)]?.leaderPri ?? 0);
  strangers.sort((a, b) => rank(b) - rank(a));
  return { strangers, treasure, hazards };
}

function displayName(special: string | null, isChamber: boolean): string {
  switch (special) {
    case "gateway": return "The Gateway";
    case "deep-pool": return "Deep Pool";
    case "viper-pit": return "Viper Pit";
    case "tomb-of-kings": return "Tomb of Kings";
    case "great-hall": return "Great Hall";
    // Extension kit (design Part 2 US-02..07) — the six kit special areas.
    case "chasm": return "The Chasm";
    case "bell-rope": return "The Bell Rope";
    case "lair": return "The Lair";
    case "whirlpool": return "The Whirlpool";
    case "gallery": return "The Gallery";
    case "well": return "The Well";
    default: return isChamber ? "Chamber" : "Tunnel";
  }
}

const OPPOSITE: Record<number, number> = { [DIR_N]: DIR_S, [DIR_E]: DIR_W, [DIR_S]: DIR_N, [DIR_W]: DIR_E };

/** The sides of the area at `coord` that face a tile whose doorway into it was tried and closed (a dead end): where the fog card's
 *  stubs go. Read from the neighbours' closed doorways, not from the dead end's own printed card. */
function fogStubsAt(coord: number, state: GameState): string {
  const { level, x, y } = unpackCoord(coord);
  return ([DIR_N, DIR_E, DIR_S, DIR_W] as const)
    .filter((d) => state.areas.some((a) => a.coord === targetCoord(d, level, x, y) && ((a.deadDoors ?? 0) & doorBit(OPPOSITE[d]!)) !== 0))
    .map((d) => DIR_NUM_TO_LETTER[d]!).join("");
}

/**
 * Project an engine PlacedArea (at index `idx`) into a ports `Area`.
 * `liveContents` overrides the floor codes (used for the party's active chamber working set).
 */
export function projectArea(
  pa: PlacedArea, idx: number, state: GameState, art: ArtTables, liveContents?: readonly number[],
): Area {
  const { level, x, y } = unpackCoord(pa.coord);
  const { d, exits, special } = decodeTopology(openCard(pa)); // the doorways still usable
  // The tile is drawn in its PRINTED orientation: stairs added only for level connectivity
  // (descent/carpet) are excluded from tile selection so the art is never rotated to fit. A placed
  // card is never rewritten, so `pa.card` is always the tile as dealt (plus any stair revealed since):
  // a doorway a failed move closed (`deadDoors`) stays on the art and is just no longer offered.
  const mirrored = pa.mirroredStairs ?? 0;
  // Games saved before the dead-end rewrite carry a pruned `card` plus the printed one in `printedCard`.
  const legacyPrinted = (pa as { printedCard?: number }).printedCard;
  const shown = decodeTopology(legacyPrinted === undefined ? pa.card : legacyPrinted | (pa.card & 96));
  const resolved = resolveTile(
    { exits: shown.exits, stairUp: shown.d.stairUp && (mirrored & 32) === 0, stairDown: shown.d.stairDown && (mirrored & 64) === 0, special: shown.special, isChamber: shown.d.chamber },
    art.tiles,
  );
  // No art for this card is a bug, never a corridor to pretend with (issue #120): report it (throws in tests) and draw the placeholder.
  let missingArt: string | undefined;
  if (!resolved) {
    missingArt = `card ${pa.card}: exits ${shown.exits || "none"}${shown.d.stairUp ? ", stair up" : ""}${shown.d.stairDown ? ", stair down" : ""}${shown.special ? `, special ${shown.special}` : ""}`;
    reportMissingTileArt(missingArt);
  }
  // Heavy treasure left in a Deep Pool lives on `dropped` (reclaimable on return); display-only
  // hazard scars (e.g. an Earthquake) live on `markers`. Show both on the floor alongside contents.
  // Extension kit (SC-EXT-13, design US-08): a parked Crypt has no content code of its own (unlike
  // Medusa's lurk, `state.cryptCoord` is a bare coordinate pointer, not an `area.contents` entry) —
  // without this, nothing renders at all while it waits to be entered, contradicting the design's
  // "the crypt card lays down and stays visible in the area (lurk presentation, like Medusa's parked
  // card)". Reuses the SAME code (200+21, Crypt/Gems) a "find" resolves onto the floor, so the visual
  // provenance is identical whether the crypt is still sealed or has already been opened.
  const cryptLurk = state.cryptCoord !== undefined && pa.coord === state.cryptCoord ? [200 + 21] : [];
  const live = liveContents ?? pa.contents;
  // A marker laid on the party's own tile (Mutiny) is also in the live working set until the party
  // moves on — draw each such card once, not twice.
  const unmatched = [...live];
  const markers = (pa.markers ?? []).filter((m) => {
    const i = unmatched.indexOf(m);
    if (i < 0) return true;
    unmatched.splice(i, 1);
    return false;
  });
  const floor = [
    ...live,
    ...(pa.dropped ?? []).map((t) => 200 + t),
    ...markers,
    ...cryptLurk,
  ];
  // Dragons sleep on the party's own tile only after the player played the Flute: in an encounter or fight those are the `lulled`
  // working set; once the chamber has played out (the lulled Dragons parked awake) every Dragon still on the floor was lulled, unless
  // the area is merely pacified. Leaving wakes them.
  const here = idx === state.partyArea;
  const lulledNow = (state.lulled ?? []).filter((id) => id === 10).length;
  const inContest = state.phase === "encounter" || state.phase === "fight";
  const sleepingDragons = !here ? 0 : inContest ? lulledNow : state.pacifiedAreas?.includes(idx) ? 0 : floor.filter((c) => c === 110).length;
  const lanes = laneCards(withStatueForRuby(floor, state), art.cards, sleepingDragons);
  // Precise Locations (SC-10.5-9): treasure sunk at a specific sub-location, kept apart from the
  // generic `treasure` lane above so it can be rendered precisely (a doorway or the island), not
  // lumped into the tile-wide floor.
  const sunkTreasure = pa.sunkTreasure?.length
    ? pa.sunkTreasure.map((b) => ({
        at: b.at === "island" ? ("island" as const) : DIR_NUM_TO_LETTER[b.at]!,
        items: laneCards(b.items.map((tid) => 200 + tid), art.cards).treasure,
      }))
    : undefined;
  // Precise Locations (SC-10.5): only the party's own (current) area has a meaningful sub-location.
  const subLocation = idx === state.partyArea
    ? (({ at, dir }) => (dir !== undefined ? { at, dir: DIR_NUM_TO_LETTER[dir] } : { at }))(getSubLocation(state))
    : undefined;
  const faceDown = !pa.faceUp || (pa.flags & AF_UNRESOLVED) !== 0;
  return {
    tileId: resolved?.tileId ?? MISSING_TILE_ID,
    ...(missingArt ? { missingArt } : {}),
    rot: (resolved?.rot ?? 0) as Area["rot"],
    level, col: x, row: y,
    exits,
    type: d.chamber ? "chamber" : "tunnel",
    up: d.stairUp, down: d.stairDown,
    special,
    name: displayName(special, d.chamber),
    note: null,
    party: idx === state.partyArea,
    subLocation,
    sunkTreasure,
    visited: pa.visited,
    // Extension kit (SC-EXT-28, design US-22): a Spell-remapped area is placed `faceUp:true` (it is
    // NOT the ordinary dead-end-frontier face-down case) but must still render as an unrevealed card
    // back until it is genuinely (re-)entered — `AF_UNRESOLVED` is the renderer's own signal for
    // that, cleared by `resolveArea` the moment a forward entry resolves it (reduce.ts:355). Without
    // this the map would show the freshly-drawn tile's real art immediately on the remap, before
    // anyone has set foot on it — contradicting the design's "the map visibly swaps the previous
    // tile for a face-down card back." A `withdraw` landing on this tile does NOT clear the flag
    // (disclosed engine gap, reduce.ts:353) — the tile stays face-down under the party until a later
    // forward entry resolves it; documented, not fixed here (no engine change in this pass).
    faceDown,
    unresolved: (pa.flags & AF_UNRESOLVED) !== 0,
    fogStubs: faceDown ? fogStubsAt(pa.coord, state) : "",
    destroyed: (pa.flags & AF_DESTROYED) !== 0,
    secretDoor: pa.secretDoor ?? null,
    secretStairs: [...(mirrored & 64 ? ["D" as const] : []), ...(mirrored & 32 ? ["U" as const] : [])],
    strangers: lanes.strangers,
    treasure: lanes.treasure,
    hazards: lanes.hazards,
  };
}
