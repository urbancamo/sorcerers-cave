import { checkRate } from "./rateLimits";
import { internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import { nextSeq, park } from "./strangerDecision";
import { getAuthUserId } from "@convex-dev/auth/server";
import { requireRole } from "./roles";
import { recordSoloFinish } from "./gameStats";
import {
  newGame as createGameState,
  validatePicks,
  reduce,
  driveStrangers,
  awaitingRequest,
  hasStrategy,
  redactState,
  GS_PLAYING,
  type GameState,
  type GameAction,
} from "@sorcerers-cave/engine";

// Permissive shape validator for the engine's GameAction union; reduce() enforces semantics.
const actionValidator = v.object({
  type: v.string(),
  dir: v.optional(v.number()),
  ti: v.optional(v.number()),
  mi: v.optional(v.number()),
  idx: v.optional(v.number()),
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  artifact: v.optional(v.number()),
  target: v.optional(v.number()),
  area: v.optional(v.number()), // spareSorcerer: the discovered area to teleport to
  borne: v.optional(v.boolean()), // setBorne: bear (wield/wear) vs stow a Sword/Staff/Ring

  // Sharing the Treasure Chest (setChestShares / dropChest): where the chest is now, who bears how many kg, and a shared chest's group id.
  source: v.optional(v.union(v.object({ floor: v.number() }), v.object({ member: v.number() }), v.object({ chest: v.number() }))),
  shares: v.optional(v.array(v.object({ mi: v.number(), kg: v.number() }))),
  chest: v.optional(v.number()),

  // chooseQuarrel: the party indices the player picks from those tied for a place in the Quarrel.
  members: v.optional(v.array(v.number())),

  // resolveRound: the player's pairing for one fight round (front/background/strangers per match).
  matches: v.optional(v.array(v.object({
    front: v.array(v.number()),
    backers: v.array(v.number()),
    strangers: v.array(v.number()),
  }))),

  // The revised combat's party decisions (`variants.combatRevision`): deploy's creatures, engage's pairs, redeploy's moves, and the
  // Scroll's choice. reduce() enforces the semantics (and that a fight is waiting for them).
  creatures: v.optional(v.array(v.number())),
  pairs: v.optional(v.array(v.object({ party: v.number(), stranger: v.number() }))),
  moves: v.optional(v.array(v.object({ creature: v.number(), match: v.number(), back: v.boolean() }))),
  use: v.optional(v.union(v.literal("destroy"), v.literal("surprise"), v.literal("decline"))),

  // Test Mode (§Test Mode): testPlaceArea's special id, testSetChamber's three id lists,
  // testForceReaction's outcome, and testForceDie/testForceAllDice's raw die value (SC-Test-10).
  // reduce() enforces semantics (including the testMode gate) — this validator only needs to
  // admit the shape.
  special: v.optional(v.number()),
  strangers: v.optional(v.array(v.number())),
  treasures: v.optional(v.array(v.number())),
  hazards: v.optional(v.array(v.number())),
  outcome: v.optional(v.union(v.literal("friendly"), v.literal("indifferent"), v.literal("hostile"))),
  value: v.optional(v.number()),
});

/** Start a new authoritative game: validate the party, build the engine state, persist it (owned by the caller). */
const colorValidator = v.union(v.literal("green"), v.literal("blue"), v.literal("yellow"), v.literal("red"));

/** A random four-uppercase-letter code (A–Z). */
function genCode(): string {
  let s = "";
  for (let i = 0; i < 4; i++) s += String.fromCharCode(65 + Math.floor(Math.random() * 26));
  return s;
}

/** Allocate a four-letter code not already used by another game (26^4 space → collisions are rare). */
export async function uniqueCode(ctx: MutationCtx): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = genCode();
    const clash = await ctx.db.query("games").withIndex("by_code", (q) => q.eq("code", code)).first();
    if (!clash) return code;
  }
  throw new Error("Could not allocate a unique game code");
}

// Extension kit (SC-EXT-29, design US-01) and the Sibyl (SC-SIB-1): the only solo-relevant, player-chosen
// keys of the shared `variants` shape (schema.ts) — a plain object validator here rather than reusing the full MP union, since a
// solo `newGame` call never sets zombies/fogLite/concurrent.
const variantsValidator = v.object({ extensionKit: v.optional(v.boolean()), sibyl: v.optional(v.boolean()) });

// Dead End rule (§6.3.2, "forced redraw"): unlike `extensionKit`, this flag is never player-chosen
// and changes scoring difficulty, so it must NOT be client-settable — `variantsValidator` above
// deliberately has no key for it, so a client literally cannot send one. Instead it's folded in
// server-side from a Convex-only env var (never `VITE_`-prefixed, so never bundled into the client),
// mirroring the other server-only switches. Absent env var ⇒ byte-identical
// to before this existed.
//
// The Sorcerer's terms (`variants.sorcererTeleport`, solo only) are folded in the same way from
// `SORCERER_TELEPORT_ENABLED`. Off by default, so games already in progress and every existing
// recording behave exactly as before (a defeated Sorcerer is simply slain).
//
// Standing traps and the Dwarf's deliberate fall (`variants.trapRules`, solo only) come from
// `TRAP_RULES_ENABLED`, off by default for the same reason (a trap is one-shot and a Dwarf always
// avoids it).
//
// The revised combat (`variants.combatRevision`, solo only; Peter's reformulated fighting rules) comes from
// `REVISED_COMBAT_ENABLED`, on by default since 2026-11-13: a fight is played round by round with a formation screen instead of the
// battle plan. Setting it to the literal string `0` turns it off (the old battle plan); a game keeps the value it was created with.
// New games on the revised combat are also stamped `variants.statueFight` (GitHub #59): the Lost Ruby's Statue is fought by the whole party
// on the formation screen. Games started before it keep the old one-member wrestle, so their replays still hold.
// They are also stamped `variants.scrollAnytime`: the Scroll is read at any decision before the dice, with no "Begin the fight" step first.
// And `variants.sleepUnseen` (GitHub #94): a doorway walked out of a chamber whose Dragon the Flute has put to sleep is not "used", because the Dragon did not see it.
// And `variants.quarrelShield` (GitHub #91): in a Quarrel a Magic Shield bearer nullifies the other fighter's magic. Older games, and the pinned search results, keep the old duel.
// And `variants.unicornApart` (GitHub #83): a Unicorn in a mixed group is approached on its own, once the others are dealt with. With a Woman or W-Hero in the party it joins at once when the others test indifferent, and stays out of a fight against them, joining when it is won.
//
// The strangers' strategy (`variants.strangerLevel`, solo only; pluggable stranger combat spec) comes from
// `STRANGER_STRATEGY`, a registered strategy id. Unset, or an id no strategy is registered under, ⇒ not stamped ⇒ the
// loadout is derived exactly as before. Never accepted from a client.
type ServerVariants = { extensionKit?: boolean; forcedRedraw?: boolean; sorcererTeleport?: boolean; trapRules?: boolean; sibyl?: boolean; strangerLevel?: string; combatRevision?: boolean; statueFight?: boolean; scrollAnytime?: boolean; sleepUnseen?: boolean; quarrelShield?: boolean; unicornApart?: boolean };
function withForcedRedraw(variants: { extensionKit?: boolean; sibyl?: boolean } | undefined): ServerVariants | undefined {
  let out: ServerVariants | undefined = variants;
  if (process.env.FORCED_REDRAW_ENABLED === "1") out = { ...out, forcedRedraw: true };
  if (process.env.SORCERER_TELEPORT_ENABLED === "1") out = { ...out, sorcererTeleport: true };
  if (process.env.TRAP_RULES_ENABLED === "1") out = { ...out, trapRules: true };
  if (process.env.REVISED_COMBAT_ENABLED !== "0") out = { ...out, combatRevision: true, statueFight: true, scrollAnytime: true, sleepUnseen: true, quarrelShield: true, unicornApart: true };
  const strategy = process.env.STRANGER_STRATEGY;
  if (strategy && hasStrategy(strategy)) out = { ...out, strangerLevel: strategy };
  return out;
}

export const newGame = mutation({
  args: { seed: v.number(), picks: v.array(v.number()), color: v.optional(colorValidator), variants: v.optional(variantsValidator) },
  handler: async (ctx, { seed, picks, color, variants }) => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) throw new Error("Unauthenticated");
    await checkRate(ctx, "newGame", ownerId);
    // Server-side authoritative check (mirrors the client's PartySelect validation) — a kit-only
    // pick (e.g. the Witch) is only legal when `variants.extensionKit` is actually set, closing off
    // a client that omits the flag to sneak a kit creature into a kit-off game.
    if (!validatePicks(picks, variants)) throw new Error("Invalid party selection");
    const effectiveVariants = withForcedRedraw(variants);
    const state = createGameState(seed, picks, effectiveVariants);
    const now = Date.now();
    const code = await uniqueCode(ctx);
    // Persist the initial conditions (seed + picks + variants) alongside the state so the full game
    // is replayable from scratch via the engine's replay() over the gameEvents action log.
    return await ctx.db.insert("games", { ownerId, code, seed, picks, variants: effectiveVariants, state, status: "active", color, createdAt: now, updatedAt: now });
  },
});

/**
 * Start a new TEST-MODE game (§Test Mode): identical to `newGame`, except the caller must hold the
 * `TEST` role (admin panel RBAC; `SYSTEM` implies it) and the resulting game carries
 * `state.testMode: true`. Anonymous players have no roles, so they are always refused.
 */
export const startTestGame = mutation({
  args: { seed: v.number(), picks: v.array(v.number()), color: v.optional(colorValidator), variants: v.optional(variantsValidator) },
  handler: async (ctx, { seed, picks, color, variants }) => {
    const ownerId = await requireRole(ctx, "TEST");
    // Test Mode party selection: no budget/stock ceiling — a scripted scenario can seat any party.
    if (!validatePicks(picks, variants, true)) throw new Error("Invalid party selection");
    const effectiveVariants = withForcedRedraw(variants);
    const state = createGameState(seed, picks, effectiveVariants, true);
    const now = Date.now();
    const code = await uniqueCode(ctx);
    return await ctx.db.insert("games", { ownerId, code, seed, picks, variants: effectiveVariants, state, status: "active", color, createdAt: now, updatedAt: now });
  },
});

/**
 * Fork a Test Mode scenario by its four-letter code into a brand-new, independently-owned game
 * with its OWN new code (§Test Mode, save/restore) — so a scripted bug-repro scenario can be
 * replayed and continued multiple times without each attempt mutating the one shared row.
 *
 * Deliberately NOT owner-scoped, unlike `resumeByCode`: a scenario is restored precisely so its
 * code can be handed to someone else in a bug report and forked into THEIR own account, mirroring
 * `replayByCode`'s existing "shareable by code" precedent for this same class of data. What keeps
 * this safe despite the small (26^4) code keyspace is the one hard gate below — only a game whose
 * OWN persisted `state.testMode` is true may ever be forked this way, so a guessed code can only
 * ever duplicate an ephemeral QA fixture (already excluded from `highScores`), never a real
 * player's in-progress game. The source row is read entirely server-side (by code, like
 * `resumeByCode`/`replayByCode`) — the new row's `state` is never taken from a client argument, so
 * this can't be used to smuggle an arbitrary forged `GameState` into a new owned row.
 *
 * The source's full `gameEvents` log is copied alongside `state`, re-seq'd from 0, so the new
 * code's own `log`/`replayByCode` stays internally consistent (replayable from scratch) and still
 * carries the player actions that led to whatever is being reported — not just a bare snapshot.
 */
export const restoreTestScenario = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const callerId = await requireRole(ctx, "TEST");
    const normalized = code.trim().toUpperCase();
    const source = await ctx.db.query("games").withIndex("by_code", (q) => q.eq("code", normalized)).first();
    if (!source) throw new Error("No game with that code");
    if (source.mode === "multi") throw new Error("Multiplayer games cannot be restored");
    if (!(source.state as GameState).testMode) throw new Error("Only a Test Mode scenario can be restored");

    const newCode = await uniqueCode(ctx);
    const now = Date.now();
    const id = await ctx.db.insert("games", {
      ownerId: callerId,
      code: newCode,
      seed: source.seed,
      picks: source.picks,
      variants: source.variants,
      state: structuredClone(source.state),
      status: source.status,
      color: source.color,
      createdAt: now,
      updatedAt: now,
    });

    const rows = await ctx.db.query("gameEvents").withIndex("by_game", (q) => q.eq("gameId", source._id)).collect();
    for (const r of rows) {
      await ctx.db.insert("gameEvents", { gameId: id, seq: r.seq, action: r.action, events: r.events });
    }

    return { id, code: newCode };
  },
});

/** Save the current game: persists nothing new (state is already authoritative) but bumps the save
 *  time and returns the four-letter code the player uses to resume it. Owner-scoped (IDOR guard). */
export const save = mutation({
  args: { id: v.id("games") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Unauthenticated");
    const game = await ctx.db.get(id);
    if (!game || game.ownerId !== callerId) throw new Error("Forbidden");
    let code = game.code;
    if (!code) code = await uniqueCode(ctx); // back-fill a code for games created before this feature
    const now = Date.now();
    await ctx.db.patch(id, { code, updatedAt: now, savedAt: now });
    return code;
  },
});

/** Resume one of YOUR saved games by its four-letter code. Returns its id, or null if no game with
 *  that code belongs to the caller. The code is only four letters (a small, guessable keyspace), so
 *  it is deliberately NOT a cross-user access token: resume is owner-scoped and never transfers
 *  ownership, so a guessed code cannot hijack another player's game. */
export const resumeByCode = mutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Unauthenticated");
    const normalized = code.trim().toUpperCase();
    const game = await ctx.db.query("games").withIndex("by_code", (q) => q.eq("code", normalized)).first();
    if (!game || game.ownerId !== callerId) return null; // owner-scoped (no ownership transfer)
    return game._id;
  },
});

/** A solo game row as a client may hold it (docs/security/review-2026-11.md, finding 1): the state without its seed and card order
 *  (`redactState`), and no top-level `seed` either, which would give the same thing away. The server keeps both and decides every draw. */
function forClient(game: Doc<"games">) {
  return { ...game, seed: undefined, state: redactState(game.state as GameState) };
}

/** Apply one player action authoritatively: reduce, persist the new state, log the events. */
export const applyAction = mutation({
  args: { id: v.id("games"), action: actionValidator },
  handler: async (ctx, { id, action }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Unauthenticated");
    const game = await ctx.db.get(id);
    if (!game) throw new Error("Game not found");
    if (game.ownerId !== callerId) throw new Error("Forbidden"); // IDOR guard
    if (game.mode === "multi") throw new Error("A multiplayer game is played through multiplayer.act"); // its state is not a solo GameState
    if (game.status !== "active") return { state: redactState(game.state as GameState), events: [] };

    // The strangers' decisions are the server's alone (P7): never accepted from a client, whatever the game's state.
    if (action.type.startsWith("strangers")) throw new Error("A stranger action cannot be sent by a client");

    const reduced = reduce(game.state as GameState, action as GameAction);
    const { events, midState } = reduced;
    // A fight that now waits on the strangers' strategy is decided in this same call; every decision is logged like a player action.
    // An external level cannot be: its decision is parked (strangerDecision.ts) and committed when the endpoint answers.
    const driven = driveStrangers(reduced.state);
    let state = driven.state;
    const blockedNoop = events.length === 1 && events[0]!.type === "blocked";
    const rows = blockedNoop ? [] : [{ action: action as GameAction, events }, ...driven.applied];
    let seq = await nextSeq(ctx, id);
    // Only a decision not yet handed over: a refused player action while one waits must not ask the endpoint a second time.
    if (driven.awaiting && !awaitingRequest(state)) state = await park(ctx, id, state, seq + rows.length);
    const status = state.gs === GS_PLAYING ? "active" : "finished";
    await ctx.db.patch(id, { state, status, updatedAt: Date.now() });
    if (status === "finished") await recordSoloFinish(ctx, game, state);

    for (const r of rows) await ctx.db.insert("gameEvents", { gameId: id, seq: seq++, action: r.action, events: r.events });
    // midState (SC-4-43): the pre-relocation presentation snapshot — never persisted,
    // returned only so the client can hold the interrupted room as the backdrop.
    // The events the client presents (dice, notices) include the strangers' automatic follow-ups: in a revised fight the
    // round's rolls (and a game-ending one) often fall in the call the server drove after the player's own action.
    // The client gets the state without the seed or the card order (it asks the server for every draw); the stored state is whole.
    return { state: redactState(state), events: [...events, ...driven.applied.flatMap((a) => a.events)], midState: midState && redactState(midState) };
  },
});

export const get = query({
  args: { id: v.id("games") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    const game = await ctx.db.get(id);
    if (!game || game.ownerId !== callerId || game.mode === "multi") return null; // owner-scoped (IDOR guard); a multiplayer game is read through its own views
    return forClient(game);
  },
});

/** The full move log for one of YOUR games: the initial conditions (`seed` + `picks`) plus every
 *  recorded action and its consequences (events), in `seq` order. This is self-contained — feeding
 *  `replay(seed, picks, moves.map(m => m.action))` reconstructs the game move-by-move, forwards and
 *  backwards. Owner-scoped (IDOR guard); returns null for a non-owner or unknown game. */
export const log = query({
  args: { id: v.id("games") },
  handler: async (ctx, { id }) => {
    const callerId = await getAuthUserId(ctx);
    const game = await ctx.db.get(id);
    if (!game || game.ownerId !== callerId || game.mode === "multi") return null; // owner-scoped (IDOR guard)
    // The log carries the seed, so a game still being played has none (it would let the player play ahead). A Test Mode game is a QA fixture.
    if (game.status === "active" && !(game.state as GameState).testMode) return null;
    return gameLog(ctx, game);
  },
});

/** Shape a game row and its recorded actions into the `log` bundle. Shared with `bugReport`, which
 *  attaches the same bundle to a GitHub issue. The caller is responsible for the ownership check. */
export async function gameLog(ctx: QueryCtx, game: Doc<"games">) {
  const rows = await ctx.db
    .query("gameEvents")
    .withIndex("by_game", (q) => q.eq("gameId", game._id))
    .collect(); // index order = seq ascending
  return {
    game: {
      code: game.code ?? null,
      seed: game.seed ?? null,   // null for games created before initial conditions were persisted
      picks: game.picks ?? null,
      color: game.color ?? null,
      status: game.status,
      createdAt: game.createdAt,
      variants: game.variants ?? undefined, // extensionKit (SC-EXT-29) — undefined ⇒ kit-off
      // Test Mode (SC-Test-1): read from the persisted state (server-authoritative, same pattern
      // highScores.ts's `save` uses for its own testMode check), NOT a top-level row column like
      // `variants` — so replay() can thread it through exactly as variants already is.
      testMode: (game.state as GameState).testMode ?? undefined,
    },
    moves: rows.map((r) => ({ seq: r.seq, action: r.action, events: r.events })),
  };
}

/** Replay bundle for any solo game by its four-letter code — deliberately SHAREABLE, not
 *  owner-scoped (spec §RB-6-3): anyone holding the code may replay the game, so unlike
 *  `resumeByCode`/`log`/`get` there is no IDOR guard here, and the bundle carries no owner
 *  identity (RB-1-7). Read-only: reconstructing the game is the client's job via the engine's
 *  replay(seed, picks, moves.map(m => m.action)). Multi games are excluded this milestone
 *  (RB-1-6); a pre-logging game (null seed/picks) is returned flagged `replayable: false`
 *  rather than crashing the viewer (RB-1-5). */
export const replayByCode = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const normalized = code.trim().toUpperCase();
    const game = await ctx.db.query("games").withIndex("by_code", (q) => q.eq("code", normalized)).first();
    if (!game) return null;
    if (game.mode === "multi") return null; // solo only in this milestone (RB-1-6)
    // A game still being played would hand over its seed (so its owner could play ahead): finished games, and Test Mode QA fixtures, only.
    if (game.status === "active" && !(game.state as GameState).testMode) return null;
    return replayBundle(ctx, game);
  },
});

/** The replay bundle for a game, whatever its status (the caller has already decided who may see it): `replayable` plus the game's initial
 *  conditions and every move up to `upToSeq` (all of them when omitted). */
async function replayBundle(ctx: QueryCtx, game: Doc<"games">, upToSeq?: number) {
  const rows = await ctx.db
    .query("gameEvents")
    .withIndex("by_game", (q) => q.eq("gameId", game._id))
    .collect(); // index order = seq ascending
  return {
    // reconstructable-from-scratch only when the initial conditions were persisted (RB-1-5)
    replayable: game.seed != null && game.picks != null,
    game: {
      code: game.code ?? null,
      seed: game.seed ?? null,
      picks: game.picks ?? null,
      color: game.color ?? null,
      status: game.status,
      createdAt: game.createdAt,
      variants: game.variants ?? undefined, // extensionKit (SC-EXT-29) — undefined ⇒ kit-off
      // Test Mode (SC-Test-1): read from the persisted state (server-authoritative, same pattern
      // highScores.ts's `save` uses for its own testMode check), NOT a top-level row column like
      // `variants` — so replay() can thread it through exactly as variants already is.
      testMode: (game.state as GameState).testMode ?? undefined,
    },
    moves: rows.filter((r) => upToSeq === undefined || r.seq <= upToSeq).map((r) => ({ seq: r.seq, action: r.action, events: r.events })),
  };
}

/** The replay of a solo game by its code, for a maintainer, whatever its status (SYSTEM role): the admin panel's replay viewer uses it when the
 *  public `replayByCode` refuses a game still being played. It carries the seed, which is why it is not public. */
export const adminReplayByCode = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    await requireRole(ctx, "SYSTEM");
    const game = await ctx.db.query("games").withIndex("by_code", (q) => q.eq("code", code.trim().toUpperCase())).first();
    if (!game || game.mode === "multi") return null;
    return replayBundle(ctx, game);
  },
});

/** For a maintainer at the command line (`npx convex run game:maintainerReplay '{"ref":"<report ref>"}'`, or `{"code":"ABCD"}`): the replay of a
 *  reported game whatever its status. By report ref it stops at the last move the player had made when they filed the report (`lastSeq`), so a
 *  game played on afterwards still replays to the moment of the bug. Internal: it cannot be called from a client. */
export const maintainerReplay = internalQuery({
  args: { ref: v.optional(v.id("bugReports")), code: v.optional(v.string()) },
  handler: async (ctx, { ref, code }) => {
    const report = ref ? await ctx.db.get(ref) : null;
    const game = report?.gameId
      ? await ctx.db.get(report.gameId)
      : code ? await ctx.db.query("games").withIndex("by_code", (q) => q.eq("code", code.trim().toUpperCase())).first() : null;
    if (!game || game.mode === "multi") return null;
    return replayBundle(ctx, game, report?.lastSeq);
  },
});

/** The signed-in player's games (newest first); empty when unauthenticated. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const ownerId = await getAuthUserId(ctx);
    if (!ownerId) return [];
    const rows = await ctx.db.query("games").withIndex("by_owner", (q) => q.eq("ownerId", ownerId)).order("desc").collect();
    return rows.filter((g) => g.mode !== "multi").map(forClient);
  },
});
