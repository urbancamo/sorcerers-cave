/* ============================================================================
 * ports.ts — the CONTRACT between the game ENGINE and the 3D VIEW layer.
 *
 * The view (src/cave3d.js + src/reveal.js) only ever talks to the engine
 * through this surface. Implement `CaveEngine` on your real engine — or write a
 * thin adapter that wraps your engine and exposes these methods — and the
 * renderer drops in unchanged.
 *
 * Golden rule: the ENGINE owns every rule (deck, draw, move-legality, hazards,
 * combat, generation). The VIEW is a pure renderer of state + events and never
 * mutates engine state.
 *
 * The reference implementation that the prototype runs against is
 * src/cave-engine-stub.reference.js — read it as the worked example of every
 * method and return shape below.
 * ========================================================================== */

import type { Notice } from '../game/eventNotices';

export type Dir = 'N' | 'E' | 'S' | 'W' | 'U' | 'D';
export type Exits = string;                 // sorted subset of "NESW" — "ESW", "NESW", ""
export type AreaType = 'chamber' | 'tunnel';
export type CardCategory = 'creature' | 'treasure' | 'artifact' | 'hazard';

/** A small card laid in a chamber (creature / treasure / artifact / hazard). */
export interface Card {
  id: string;            // unique card id, e.g. "s01-3"
  name: string;          // "Dragon", "Charmed Flute"
  category: CardCategory;
  entityId?: string;     // your engine's canonical entity id, if any
  file: string;          // path/URL to the card-art PNG
  asleep?: boolean;      // a creature put to sleep by Lotus Dust — drawn with a sleep effect, inert
  // Extension kit (SC-EXT-10/11, design US-06): a Gallery statue — a stone stranger, inert scenery
  // until reanimated (Magic Staff group-wake or Holy Water single-target). Distinct from `asleep`
  // (Lotus Dust): different cause, different renderer overlay (a STONE marker, not a "Zzz").
  stone?: boolean;
}

/** A placed tile = one "area" (chamber or tunnel) on the grid. */
export interface Area {
  // identity & placement
  tileId: string;        // which tile artwork, e.g. "s12-3" (MISSING_TILE_ID when none matches the card: a bug, drawn as a placeholder)
  missingArt?: string;   // set with MISSING_TILE_ID: which card/doorways had no art, printed on the placeholder tile
  rot: 0 | 90 | 180 | 270; // clockwise rotation applied to BOTH art and exits
  level: number;         // 1 = top/surface level, increasing DOWNWARD
  col: number;           // grid column (east = +)
  row: number;           // grid row   (south = +)

  // topology — this is what makes corridors connect
  exits: Exits;          // open sides AFTER rotation
  type: AreaType;
  up: boolean;           // has an ascending staircase
  down: boolean;         // has a descending staircase
  special: string | null;// named-area key (e.g. "gateway", "great-hall") or null

  // presentation & state
  name: string;          // display name ("Dragon's Lair", "Tunnel")
  note?: string | null;  // optional flavour line for empty areas
  party: boolean;        // the party currently stands here
  // Precise Locations (engine SC-10.5): where the party sits on THIS tile — only ever set on the
  // current area (`party === true`). "doorway" carries the compass side it's standing in; "centre"
  // and "island" (the four special areas only, never "centre") have no direction of their own.
  subLocation?: { at: 'doorway' | 'centre' | 'island'; dir?: 'N' | 'E' | 'S' | 'W' };
  visited: boolean;
  faceDown: boolean;     // placed but unrevealed (excluded from edge-matching)
  unresolved?: boolean;  // a Spell's replacement tile, not yet entered (the engine's AF_UNRESOLVED): lets the view tell it from the tile it replaced
  // Sides of this area facing a tile whose doorway into it was tried and found a dead end (N,E,S,W order): where the fog card
  // shown over it while face down puts its stubs. Empty for a face-down tile nobody tried a doorway into (e.g. a Spell remap).
  fogStubs?: Exits;
  destroyed: boolean;    // collapsed by an earthquake — impassable, drawn as rubble
  secretDoor: number | null; // discovery order of a secret-door stair up (0 → "A"), else null
  secretStairs?: ('D' | 'U')[]; // which of `up`/`down` are secret stairs (added by the engine, not printed on the card), down first

  // PERSISTENT chamber contents — the cards laid on this area's floor.
  // This is the "AC[area]" the player sees for the rest of the game.
  strangers: Card[];     // creatures
  treasure: Card[];      // treasure + artifacts
  hazards: Card[];       // hazards (resolved on entry; retained for the record)
  // Precise Locations (engine SC-10.5-9): treasure deliberately cast onto one of the four special
  // areas, precisely positioned at the sub-location it was cast from — distinct from `treasure`
  // above (which already includes the OTHER, un-bucketed Deep-Pool `dropped` pile). Absent/empty
  // on every ordinary area.
  sunkTreasure?: { at: 'island' | 'N' | 'E' | 'S' | 'W'; items: Card[] }[];
}

/** Immutable snapshot for binding the HUD. */
export interface StateSnapshot {
  level: number; col: number; row: number;
  turn: number;
  placed: number;        // areas placed so far
  deckLeft: number;      // tiles remaining in the area deck
  deckTotal: number;     // full area-deck size (varies by game variant / expansions)
  current: Area;
}

/** A legal move offered from the current area. */
export interface Move {
  dir: Dir;
  kind: 'known' | 'undrawn' | 'stair' | 'exit';   // known=neighbour exists, undrawn=frontier, exit=leave the cave (level-1 up-stair)
  target: { level: number; col: number; row: number };
}

/** Cards to surface when entering (or re-entering) a chamber. */
export interface ChamberDraw {
  draws: Card[];         // cards now standing on the chamber floor
  firstVisit: boolean;   // true the first time (cards are drawn); false on return
}

/** The result of tryMove() — the view choreographs this. */
export type MoveEvent =
  | { moved: false; deadEnd?: boolean; whirlpool?: boolean; placed?: Area | null; held?: string } // placed: a tile drawn onto a dead-end frontier (party stays put); held: the game phase that keeps the party where it is
  | {
      moved: true;
      dir: Dir;
      area: Area;              // area arrived in (now current)
      placed?: Area | null;    // non-null ONLY when a new tile was drawn & placed
      descended?: 'D';         // present when a down-staircase was taken
      ascended?: 'U';          // present when an up-staircase was taken
      fell?: boolean;          // present when a trap dropped the party a level (one-way, no climb back)
      whirlpool?: { dragged: boolean }; // the move crossed a Whirlpool: its die shows first; a drag drops the party a level
      trap?: 'sprung' | 'avoided'; // a trap fired: 'sprung' = fell, 'avoided' = a dwarf guided past it
      chamber?: ChamberDraw;   // present when the area has on-floor cards to reveal
      notices?: Notice[];      // feedback for otherwise-silent outcomes (viper deaths, hazards, Deep Pool, effects)
    };

/** The surface the view requires of the engine. */
export interface CaveEngine {
  /** All placed areas (any order). */
  readonly areas: Area[];
  /** Same areas keyed by `${level},${col},${row}` for O(1) neighbour lookup. */
  readonly placed: Map<string, Area>;
  /** Shallowest level number (the surface / entry level). */
  readonly startLevel: number;
  /** The area the party currently occupies. */
  readonly current: Area;

  /** HUD snapshot. */
  state(): StateSnapshot;

  /** Legal moves from `current` — lateral exits, stairs, and undrawn frontiers. */
  openMoves(): Move[];

  /**
   * Attempt one step in `dir`.
   * - On an UNDRAWN frontier the engine MUST draw a tile whose edges match every
   *   already-placed neighbour (so corridors always connect) and return it as
   *   `placed`.
   * - On a chamber's first visit it draws the small cards and returns them in
   *   `chamber.draws` (also persisting them onto Area.strangers/treasure/hazards).
   * Pure w.r.t. the view: the view only reads the returned event.
   */
  /** May wait on the server (a move can draw a tile, and only the server holds the packs); the stub engine answers at once. */
  tryMove(dir: Dir): MoveEvent | Promise<MoveEvent>;

  /** True when the party may leave the Cave from `current` (a level-1 up-stair, spec §"Movement"). */
  canExit(): boolean;

  /** Leave the Cave (ends the game with GS_ESCAPED). Only valid when `canExit()`. */
  exit(): void;

  /** Abandon the expedition (ends the game with GS_QUIT) — the score is still tallied. */
  quit(): void;
}

/* ----------------------------------------------------------------------------
 * RevealContext — how src/reveal.js (the chamber discovery overlay) is wired.
 * reveal.js NARRATES ev.chamber (hazard banners, reaction rolls, encounter
 * choices, dice) and reports the player's single decision back via these
 * callbacks. It never mutates the engine; your engine drives the real rounds.
 * -------------------------------------------------------------------------- */
export interface RevealContext {
  party: Array<{ name: string; fs: number; mp: number; charisma: boolean }>;
  focusCard(card: Card): void;          // show a card large in the side panel
  snapToTile(area: Area): void;         // camera → overhead + isolate this level
  markStrangers(state: 'join' | 'slain'): void;
  markTreasure(state: 'take'): void;
  onResolved(area: Area): void;         // discovery beat finished
}
