import {
  reduce, legalActions, unpackCoord, packCoord, targetCoord, AF_DESTROYED,
  type GameState, type GameAction, type GameEvent,
} from "@sorcerers-cave/engine";
import { whirlpoolMove } from "./whirlpoolMove";
import type { CaveEngine, Area, StateSnapshot, Move, MoveEvent, Dir } from "./ports";
import { projectArea, encodeWorkingSet, areaKey, laneCards, withStatueForRuby, type ArtTables } from "./projection";
import { eventNotices } from "../game/eventNotices";

const DIR_TO_NUM: Record<Dir, number> = { N: 1, E: 2, S: 3, W: 4, U: 5, D: 6 };
const NUM_TO_DIR: Record<number, Dir> = { 1: "N", 2: "E", 3: "S", 4: "W", 5: "U", 6: "D" };

export interface AdapterOptions {
  /** Forward each accepted action (the seam D-3 uses to dispatch to Convex). */
  onAction?: (action: GameAction) => void;
  /** A game played against the server: runs an action there and resolves with the new state and events (or null when it was not played).
   *  The client is not given the seed or the card order (docs/security/review-2026-11.md, finding 1), so a move, which may draw a tile,
   *  can only be decided by the server; the adapter then animates what it is sent. It does the sending, so `onAction` is not used for
   *  a move. Without it (the tutorial, replays) the engine runs here, on the full state. */
  act?: (action: GameAction) => Promise<{ state?: GameState; events: GameEvent[] } | null>;
  /** Multiplayer turn-gate: when present and false, no moves/exits are offered or accepted. */
  canAct?: () => boolean;
  /** Solo: treasure on the floor never has to be dealt with. During a pickup the doorways are offered, and walking through one
   *  leaves the treasure first (the same `leaveTreasure` the engine already has), so no "Leave the treasure" button is needed. */
  leavePickupOnMove?: boolean;
}

export interface CaveAdapter extends CaveEngine {
  /**
   * Replace the local mirror (D-3 reconcile from the authoritative snapshot). `canAct`, when
   * given, overrides `opts.canAct` for every later `acting()` check (openMoves/tryMove) until
   * the next `sync` call — set synchronously, during render, alongside the state it corresponds
   * to (see `useCaveGame.ts`'s `present`). This exists because `opts.canAct` (multiplayer's own
   * turn-gate, and solo's `GameScreen.tsx` `presentingRef`) is a live-read ref: a *later* render's
   * body can flip it before an *earlier* render's deferred `CaveCanvas` effect calls
   * `openMoves()`, so the exit-marker refresh can see a "can't act" snapshot that doesn't match
   * the state it just rendered (bug: Deep Pool crossing notices left exit markers stuck at zero
   * even though the move had already resolved and `tryMove` itself worked fine). Passing `canAct`
   * here freezes the value to the SAME render pass that produced `next`, closing that window.
   */
  sync(next: GameState, canAct?: boolean): void;
}

export function createCaveAdapter(initial: GameState, art: ArtTables, opts: AdapterOptions = {}): CaveAdapter {
  let state = initial;
  let canActOverride: boolean | null = null;
  // true unless a turn-gate says otherwise; an explicit `sync(_, canAct)` override (set
  // render-synchronously) always wins over the live `opts.canAct` read once one has been given.
  const acting = () => canActOverride ?? (!opts.canAct || opts.canAct());

  // Live floor codes for the party's current area = the active working set PLUS anything parked on
  // that tile's `contents`. enterChamber clears `contents` on entry, so for the current tile it only
  // holds items dropped here this visit (dropTreasure) — merge them so a just-dropped item shows
  // immediately even while an encounter/pickup working set is active. Undefined when the floor is bare.
  const leavingPickup = () => !!opts.leavePickupOnMove && state.phase === "pickup";

  const liveForCurrent = (): number[] | undefined => {
    const parked = state.areas[state.partyArea]?.contents ?? [];
    const merged = [...encodeWorkingSet(state), ...parked];
    return merged.length ? merged : undefined;
  };

  const projectAll = (): Area[] =>
    state.areas.map((pa, i) => projectArea(pa, i, state, art, i === state.partyArea ? liveForCurrent() : undefined));

  const adapter: CaveAdapter = {
    get areas() { return projectAll(); },
    get placed() {
      const m = new Map<string, Area>();
      for (const a of projectAll()) m.set(areaKey(a.level, a.col, a.row), a);
      return m;
    },
    get startLevel() { return Math.min(...state.areas.map((a) => unpackCoord(a.coord).level)); },
    get current() {
      const i = state.partyArea;
      return projectArea(state.areas[i]!, i, state, art, liveForCurrent());
    },
    state(): StateSnapshot {
      const current = adapter.current;
      return {
        level: current.level, col: current.col, row: current.row,
        turn: state.turn,
        placed: state.areas.length,
        deckLeft: state.largePack.length - state.largeIdx,
        deckTotal: state.largePack.length, // full area deck (varies by game variant / expansions)
        current,
      };
    },
    openMoves(): Move[] {
      if (!acting()) return []; // not your turn → no doorways offered
      // Mirrors selectors.ts's own gate (SC-4-18a, Gap C bug fix 2026-08-04): during the one-shot
      // `indiffLeaveOpen` window opened by a qualifying indifferent test, the party may also leave
      // an encounter by any doorway, so exit chevrons must appear there too — but only for that one
      // turn, not for as long as `indiffStreak >= 1` (a dead-end attempt or testing again closes it).
      const leavingIndifferentEncounter = state.phase === "encounter" && state.indiffLeaveOpen === true;
      if (state.phase !== "explore" && !leavingIndifferentEncounter && !leavingPickup()) return [];
      // The explore view of a pickup: its doorways are the ones the party would have once it has left the treasure.
      const view = leavingPickup() ? { ...state, phase: "explore" as const } : state;
      const { level, x, y } = unpackCoord(state.areas[state.partyArea]!.coord);
      const moves: Move[] = [];
      for (const a of legalActions(view)) {
        if (a.type !== "move") continue;
        const dir = NUM_TO_DIR[a.dir]!;
        const t = unpackCoord(targetCoord(a.dir, level, x, y));
        const target = { level: t.level, col: t.x, row: t.y };
        const known = state.areas.find((ar) => ar.coord === packCoord(target.level, target.col, target.row));
        // An earthquake-collapsed area is impassable — don't offer a doorway onto it.
        if (known && (known.flags & AF_DESTROYED) !== 0) continue;
        const kind: Move["kind"] = dir === "U" || dir === "D" ? "stair" : known ? "known" : "undrawn";
        moves.push({ dir, kind, target });
      }
      // The Cave exit: any level-1 up-stair offers exitCave instead of a move-up (spec §"Movement").
      // Surface it as a "U" marker so it's clickable; doMove routes it through the exit confirmation.
      if (legalActions(view).some((a) => a.type === "exitCave")) {
        moves.push({ dir: "U", kind: "exit", target: { level, col: x, row: y } });
      }
      return moves;
    },
    canExit(): boolean {
      return acting() && state.phase === "explore" && legalActions(state).some((a) => a.type === "exitCave");
    },
    exit(): void {
      if (!acting()) return;
      const action: GameAction = { type: "exitCave" };
      const { state: next } = reduce(state, action);
      state = next;
      opts.onAction?.(action);
    },
    quit(): void {
      if (!acting()) return;
      const action: GameAction = { type: "quit" };
      const { state: next } = reduce(state, action);
      state = next;
      opts.onAction?.(action);
    },
    async tryMove(dir: Dir): Promise<MoveEvent> {
      if (!acting()) return { moved: false }; // not your turn
      // Held where it is (an encounter, a fight, a treasure choice…): say so, rather than "no exit that way" (issue #139).
      // The same gate as exits() above, so a move is refused here exactly when no doorway chevrons are shown.
      const leavingIndifferentEncounter = state.phase === "encounter" && state.indiffLeaveOpen === true;
      if (state.phase !== "explore" && !leavingIndifferentEncounter && !leavingPickup()) return { moved: false, held: state.phase };
      // Walking away from a pickup leaves the treasure first; only recorded once the move itself is accepted.
      const leave: GameAction | null = leavingPickup() ? { type: "leaveTreasure" } : null;
      const num = DIR_TO_NUM[dir];
      const action: GameAction = { type: "move", dir: num };
      let before = state;
      let next: GameState;
      let events: GameEvent[];
      if (opts.act) {
        // The server decides the move (it holds the packs and the seed). Leaving a pickup is a separate action, sent first.
        if (leave) await opts.act(leave);
        const res = await opts.act(action);
        if (!res?.state || res.events.some((e) => e.type === "blocked")) return { moved: false }; // no exit that way — nothing drawn or placed
        ({ state: next, events } = res);
      } else {
        before = leave ? reduce(state, leave).state : state;
        ({ state: next, events } = reduce(before, action));
        if (events.some((e) => e.type === "blocked")) return { moved: false }; // no exit that way — nothing drawn or placed
        if (leave) opts.onAction?.(leave);
      }
      const deadEnd = events.some((e) => e.type === "deadEnd");
      if (deadEnd) {
        // a tile may have been drawn onto the frontier; keep the placement (pruned exit + face-down tile)
        state = next;
        if (!opts.act) opts.onAction?.(action);
        const drew = next.areas.length > before.areas.length;
        const placed = drew ? projectArea(next.areas[next.areas.length - 1]!, next.areas.length - 1, next, art) : null;
        return { moved: false, deadEnd: true, placed, ...(events.some((e) => e.type === "deadEnd" && e.whirlpool) ? { whirlpool: true } : {}) };
      }
      state = next;
      if (!opts.act) opts.onAction?.(action);
      const idx = next.partyArea;
      const arrived = next.areas[idx]!;
      const grew = next.areas.length > before.areas.length;
      const area = projectArea(arrived, idx, next, art, liveForCurrent());
      const ev: MoveEvent = { moved: true, dir, area, placed: grew ? area : null };
      if (dir === "D") ev.descended = "D";
      if (dir === "U") ev.ascended = "U";
      if (events.some((e) => e.type === "trapSprung")) { ev.trap = "sprung"; ev.fell = true; }
      else if (events.some((e) => e.type === "trapAvoided")) ev.trap = "avoided";
      const wp = whirlpoolMove(events);
      if (wp) { ev.whirlpool = wp; if (wp.dragged) ev.fell = true; }
      const drew = events.find((e): e is Extract<GameEvent, { type: "drewChamber" }> => e.type === "drewChamber");
      if (drew) {
        // Build the draw display from the drewChamber event (the full draw, captured BEFORE
        // hazards fire and clear themselves) — not from post-resolution state, which would
        // under-count any drawn hazard and so misreport extra-draw chambers (Tomb / Great Hall).
        const codes = [
          ...drew.strangers.map((id) => 100 + id),
          ...drew.treasures.map((id) => 200 + id),
          ...drew.hazards.map((id) => 300 + id),
        ];
        const drawn = laneCards(withStatueForRuby(codes, next), art.cards);
        const wasVisited = before.areas.find((a) => a.coord === arrived.coord)?.visited ?? false;
        ev.chamber = { draws: [...drawn.strangers, ...drawn.treasure, ...drawn.hazards], firstVisit: !wasVisited };
      }
      // Feedback for otherwise-silent outcomes of the move (viper deaths, hazards, Deep Pool,
      // special-area effects). The renderer surfaces these; chamber/trap have their own UI.
      const notices = eventNotices(events);
      if (notices.length) ev.notices = notices;
      return ev;
    },
    sync(next: GameState, canAct?: boolean) {
      state = next;
      if (canAct !== undefined) canActOverride = canAct;
    },
  };
  return adapter;
}
