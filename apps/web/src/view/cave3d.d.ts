import type { CaveEngine, Card, Area } from "./ports";
import type { Seal } from "./sealing";
import type { TileArt } from "../data/manifest";
import type { Award } from "../game/awards";

/** A treasure or artifact a member is carrying, with its small-card art (if resolved). */
export interface ViewItem {
  name: string;
  file: string | null;  // small-card image URL, or null when unresolved (e.g. under test)
  weight: number;        // kg (0 for artifacts)
  artifact: boolean;
}
export interface ViewPartyMember {
  sig: string; name: string; label: string; lead?: boolean;
  partyIndex?: number; // the member's index in the engine's party (the roster drops the fallen and reorders)
  card: string | null; // the member's creature small-card art (used to lay petrified members in the chamber)
  items: ViewItem[];
  awards: Award[];            // permanent earned marks (dragon-slayer, Elixir bonus) — see game/awards.ts
  dragonCard: string | null;  // the Dragon creature's small-card art, drawn inverted once per kill
  carry: number;  // capacity (kg)
  load: number;   // carried heavy weight (kg), including any share of a Treasure Chest
  chestNote?: string; // "Bearing 50 kg of the Treasure Chest, shared with …" when the member bears a share
  fs: number; mp: number; charisma: boolean; // the printed strength and magic
  fsParts?: { label: string; n: number }[]; // each bonus now in effect on top of them (a wielded weapon, Dragon kills…); see game/figures.ts
  mpParts?: { label: string; n: number }[];
  ally: boolean;      // befriended stranger (status 1), not an original recruit
  petrified: boolean; // turned to stone (status 2) — incapacitated until cured
  stoneArea: number | null; // when petrified, the area index it was left in (for the in-chamber display)
  sibyl?: boolean;    // the optional Sibyl travelling with the party: listed in the roster, but no fighter (a party flag, not a member)
}
export interface BootOptions {
  mount: HTMLElement;
  engine: CaveEngine;
  tiles: Map<string, TileArt>;
  deadEnd?: (exits: string) => string | null; // the fog dead-end card's image URL for a face-down area with stubs on these sides
  sealed?: (exits: string) => string | null; // the sealing card's image URL with a stone block on these sides (sealing.ts)
  /** Seals that appeared while the game was watched (the last area card was just drawn), held back so the shell can show them one by one
   *  and lay each with `laySeal`. Deepest level first. Without this option they are laid at once. */
  onSealing?: (seals: (Seal & { file: string | null })[]) => void;
  party: ViewPartyMember[];
  tileAR: number;
  partyColor?: string; // marker colour (hex)
  multiplayer?: boolean; // tints per-party markers (e.g. secret doors) with partyColor when true
  // Thin shell: card selection and roster clicks are reported to React instead of drawn into the vanilla card panel.
  // `explicit` is true when the player clicked (so it may take over a held Settings slot), false for the automatic card on arrival.
  onSelectCard?: (card: Card | null, where: string, explicit: boolean) => void;
  onSelectMember?: (member: ViewPartyMember) => void;
  onSelectArea?: (area: Area, file: string | null, rot: number) => void;
  onQuit?: () => void; // when set, the HUD "Quit" delegates here instead of the built-in confirm (multiplayer)
}
export function boot(opts: BootOptions): Promise<{
  dispose(): void;
  refresh(): void;
  setParty(party: ViewPartyMember[]): void;
  setOtherParties(list: { color: string; col: number; row: number; level: number }[]): void;
  focusArea(a: { col: number; row: number; level: number }): void;
  frameArea(a: { col: number; row: number; level: number }, instant?: boolean): void; // overhead view of that chamber; instant = cut, no flight
  snapOnArrival(): void; // the next time the party moves, frame its new tile as the Home button does
  setPicker(opts: { destinations: { idx: number; col: number; row: number; level: number }[]; onPick: (idx: number) => void; prompt?: string } | null): void;
  peekTile(a: { col: number; row: number; level: number }): void;
  laySeal(seal: Seal): void; // lay one seal held for the tremor
}>;
