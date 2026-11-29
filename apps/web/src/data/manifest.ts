import type { AssetManifest, AssetCategory, AssetItem } from "@sorcerers-cave/assets";
import { ASSET_BASE } from "@sorcerers-cave/assets";

export type Rot = 0 | 90 | 180 | 270;
export type TileKind = "chamber" | "tunnel" | "gateway";
export type Category = "creature" | "treasure" | "hazard" | "award";

/** A tile artwork (canonical, north-up) resolved from the manifest. */
export interface TileArt {
  tileId: string;
  file: string;
  exits: string;        // canonical, N,E,S,W order
  type: TileKind;
  stairUp: boolean;
  stairDown: boolean;
  special: string | null;
}

/** A small-card artwork resolved from the manifest. */
export interface CardArt {
  cardId: string;
  file: string;
  name: string;
  category: Category;
  entityId: number | null;
  /** Present (true) only on cards sourced from the extension kit's `cardsExtension` category.
   *  Later UI work (US-26/US-08) uses this to prefer kit art when a draw is kit-sourced. */
  kitArt?: true;
}

/** A fog dead-end card (landscape, like the tiles) resolved from the manifest: it shows only the doorway stubs of the
 *  dead-end area card it stands for. */
export interface DeadEndArt {
  exits: string;        // canonical, N,E,S,W order
  file: string;
}

/** The topology a placed area needs art for (engine-agnostic; the caller decodes engine cards). */
export interface Topology {
  exits: string;        // ABSOLUTE exits (engine's final orientation)
  stairUp: boolean;
  stairDown: boolean;
  special: string | null;
  isChamber: boolean;
}

const NESW = ["N", "E", "S", "W"] as const;

/** Canonicalise an exits string to N,E,S,W order (drops anything else). */
export function normExits(exits: string): string {
  return NESW.filter((d) => exits.includes(d)).join("");
}

const tileIdOf = (file: string) => file.replace(/^area-tile-/, "").replace(/\.png$/, "");
const cardIdOf = (file: string) => file.replace(/^small-card-/, "").replace(/\.(png|jpe?g)$/, "");
const urlOf = (dir: string, file: string) => `${ASSET_BASE}/${dir}/${file}`;

const tilesOf = (cat: AssetCategory | undefined): TileArt[] =>
  (cat?.items ?? []).map((it: AssetItem) => ({
    tileId: tileIdOf(it.file),
    file: urlOf(cat!.dir, it.file),
    exits: normExits(it.exits ?? ""),
    type: (it.tileType ?? "tunnel") as TileKind,
    stairUp: !!it.stairUp,
    stairDown: !!it.stairDown,
    special: it.special ?? null,
  }));

const cardsOf = (cat: AssetCategory | undefined, kitArt?: true): CardArt[] =>
  (cat?.items ?? []).map((it: AssetItem) => ({
    cardId: cardIdOf(it.file),
    file: urlOf(cat!.dir, it.file),
    name: it.name ?? "",
    category: (it.category ?? "treasure") as Category,
    entityId: it.entityId ?? null,
    ...(kitArt ? { kitArt } : {}),
  }));

const deadEndsOf = (cat: AssetCategory | undefined): DeadEndArt[] =>
  (cat?.items ?? []).map((it: AssetItem) => ({ exits: normExits(it.exits ?? ""), file: urlOf(cat!.dir, it.file) }));

/**
 * Parse the raw manifest into tile and card art tables. `tilesExtension`/`cardsExtension` (the
 * extension kit's art) are always merged in — kit-off games never place/draw the kit's tile or
 * entity ids, so the extra entries are inert; this keeps the merge unconditional and simple
 * (design §1.4). Extension cards carry `kitArt: true` for later kit-art-preference logic.
 */
export function parseManifest(m: AssetManifest): { tiles: TileArt[]; cards: CardArt[]; deadEnds: DeadEndArt[]; sealedEnds: DeadEndArt[] } {
  const tiles: TileArt[] = [...tilesOf(m.categories["tiles"]), ...tilesOf(m.categories["tilesExtension"])];
  const cards: CardArt[] = [...cardsOf(m.categories["cards"]), ...cardsOf(m.categories["cardsExtension"], true)];
  return { tiles, cards, deadEnds: deadEndsOf(m.categories["deadEnds"]), sealedEnds: deadEndsOf(m.categories["sealedEnds"]) };
}

/** The sealing card with a stone block on exactly these sides (all 15 combinations exist). Null when the manifest has none. */
export function resolveSeal(exits: string, sealedEnds: DeadEndArt[]): DeadEndArt | null {
  const want = normExits(exits);
  return sealedEnds.find((d) => d.exits === want) ?? null;
}

/** The fog card with a stub on each of these sides. There is no card for three stubs (or none), so those get the plain fog card —
 *  the one with no stubs (NESW). Null when the manifest has no fog cards at all. */
export function resolveDeadEnd(exits: string, deadEnds: DeadEndArt[]): DeadEndArt | null {
  const want = normExits(exits);
  return deadEnds.find((d) => d.exits === want) ?? deadEnds.find((d) => d.exits === "NESW") ?? null;
}

/**
 * Resolve a topology to a tile artwork; null if no art matches.
 * Tiles are LANDSCAPE and the cave grid is landscape-celled, so a rotated tile never fits a
 * cell — every area card is therefore drawn in its printed orientation (rot 0). The full deck
 * is covered at rot 0 (enforced by tileOrientation.test); rotation is intentionally not done.
 *
 * A special area (one printed card, one manifest entry) matches its art as a subset of the
 * art's printed exits rather than requiring equality, so a special never falls back to
 * `art.tiles[0]` (an arbitrary, non-special tile) — mechanically still the Whirlpool/Viper Pit/etc.,
 * but visually indistinguishable from a plain tunnel. (The engine no longer rewrites a placed card
 * when a doorway proves dead — it records it in `deadDoors` — but the tolerance is harmless and keeps
 * old saved games drawing correctly.) Ordinary tiles keep the exact match — the base deck has many similarly-shaped variants that aren't
 * interchangeable the way a special's single art asset is.
 */
export function resolveTile(topo: Topology, tiles: TileArt[]): { tileId: string; rot: Rot } | null {
  const want = normExits(topo.exits);
  for (const t of tiles) {
    const exitsMatch = topo.special !== null ? [...want].every((d) => t.exits.includes(d)) : t.exits === want;
    if (
      t.special === topo.special &&
      t.stairUp === topo.stairUp &&
      t.stairDown === topo.stairDown &&
      (topo.special !== null || (t.type === "chamber") === topo.isChamber) &&
      exitsMatch
    ) {
      return { tileId: t.tileId, rot: 0 };
    }
  }
  return null;
}

/** Resolve a small card by category + engine entity id; null if none. */
export function resolveCard(category: Category, entityId: number, cards: CardArt[]): CardArt | null {
  return cards.find((c) => c.category === category && c.entityId === entityId) ?? null;
}

/** All distinct card images for an entity, in manifest (deck) order — the physical copies of that
 *  creature/treasure/hazard. Used to give each duplicate (e.g. the 6 Men) its own illustration. */
export function cardsFor(category: Category, entityId: number, cards: CardArt[]): CardArt[] {
  return cards.filter((c) => c.category === category && c.entityId === entityId);
}

/** The nth physical copy's image for an entity, wrapping if there are more copies than images. */
export function resolveCardVariant(category: Category, entityId: number, n: number, cards: CardArt[]): CardArt | null {
  const arts = cardsFor(category, entityId, cards);
  return arts.length ? arts[n % arts.length]! : null;
}

/** Index tiles by tileId for O(1) lookup (used by the renderer adapter in D-2). */
export function indexTilesById(tiles: TileArt[]): Map<string, TileArt> {
  return new Map(tiles.map((t) => [t.tileId, t]));
}

/** Fetch + parse the served manifest at runtime (browser). */
export async function loadManifest(base: string = ASSET_BASE): Promise<{ tiles: TileArt[]; cards: CardArt[]; deadEnds: DeadEndArt[]; sealedEnds: DeadEndArt[] }> {
  const res = await fetch(`${base}/manifest.json`);
  if (!res.ok) throw new Error(`manifest fetch failed: ${res.status}`);
  return parseManifest((await res.json()) as AssetManifest);
}
