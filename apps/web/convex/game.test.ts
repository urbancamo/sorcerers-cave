import { convexTest } from "convex-test";
import { expect, test, describe, beforeEach, afterEach, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import type { Id } from "./_generated/dataModel";
import { newGame as createGameState, redactState } from "@sorcerers-cave/engine";

const modules = import.meta.glob("./**/*.*s");

// Authenticate the convex-test client as a fresh anonymous user (no JWT available in tests).
// getAuthUserId parses the user id from the subject's first `|`-segment.
export async function asUser(t: ReturnType<typeof convexTest>, roles?: ("SYSTEM" | "USER" | "ANALYTICS" | "TEST")[]) {
  const userId = await t.run((ctx) => ctx.db.insert("users", roles ? { roles } : {}));
  return { as: t.withIdentity({ subject: `${userId}|session` }), userId };
}
// The row as the server stores it. `get`, `applyAction` and the views send a client the state WITHOUT its seed and card order (redactState),
// so a test of the real, whole state reads it here.
export const stored = (t: ReturnType<typeof convexTest>, id: Id<"games">) => t.run((ctx) => ctx.db.get(id));
// End a game (the replay and log of one still being played are not served: they carry its seed).
const finish = (as: Awaited<ReturnType<typeof asUser>>["as"], id: Id<"games">) => as.mutation(api.game.applyAction, { id, action: { type: "quit" } });
// A signed-in admin holding the TEST role (Test Mode is gated on it, not on a secret).
export const asTester = (t: ReturnType<typeof convexTest>) => asUser(t, ["TEST"]);

test("newGame builds and persists a real engine GameState", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 123, picks: [0] }); // Hero, cost 6
  const game = await as.query(api.game.get, { id });
  expect(game?.status).toBe("active");
  // The engine advances the seed through deck shuffles, so assert engine structure, not the input seed.
  expect(game?.state.phase).toBe("explore");
  expect(game?.state.turn).toBe(1);
  expect(game?.state.areas.length).toBe(1);        // the gateway
  expect(game?.state.party.map((m: { creatureId: number }) => m.creatureId)).toEqual([0]);
  // The server runs the SAME deterministic engine as the client; the client is sent it without the seed and the card order.
  expect((await stored(t, id))?.state).toEqual(createGameState(123, [0]));
  expect(game?.state).toEqual(redactState(createGameState(123, [0])));
});

test("newGame requires authentication", async () => {
  const t = convexTest(schema, modules);
  await expect(t.mutation(api.game.newGame, { seed: 1, picks: [0] })).rejects.toThrow();
});

test("newGame rejects an illegal party selection", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  await expect(as.mutation(api.game.newGame, { seed: 1, picks: [] })).rejects.toThrow();
  await expect(as.mutation(api.game.newGame, { seed: 1, picks: [8] })).rejects.toThrow(); // Wizard not selectable (cost null)
});

// ---------------------------------------------------------------------------
// Dead End rule (§6.3.2, "forced redraw"): server-stamped from a Convex-only env var, never
// accepted from the client — mirrors the Test Mode pattern (never a VITE_-prefixed name).
// ---------------------------------------------------------------------------
describe("forcedRedraw (leaderboard-affecting, so never client-settable)", () => {
  const ORIGINAL = process.env.FORCED_REDRAW_ENABLED;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.FORCED_REDRAW_ENABLED;
    else process.env.FORCED_REDRAW_ENABLED = ORIGINAL;
  });

  test("newGame: unset env var ⇒ no forcedRedraw key on the stored game, regardless of client input", async () => {
    delete process.env.FORCED_REDRAW_ENABLED;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.forcedRedraw).toBeUndefined();
  });

  test("newGame: FORCED_REDRAW_ENABLED=1 ⇒ every new game gets forcedRedraw:true, with zero client involvement", async () => {
    process.env.FORCED_REDRAW_ENABLED = "1";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.forcedRedraw).toBe(true);
    // Persisted alongside the game so replay()/the game log reconstruct with the flag included.
    expect(game?.variants?.forcedRedraw).toBe(true);
  });

  test("startTestGame: FORCED_REDRAW_ENABLED=1 also stamps a test-mode game", async () => {
    process.env.FORCED_REDRAW_ENABLED = "1";
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    const id = await as.mutation(api.game.startTestGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.forcedRedraw).toBe(true);
    expect(game?.state.testMode).toBe(true); // unaffected — the two flags are independent
  });
});

// ---------------------------------------------------------------------------
// The Sorcerer's terms (`variants.sorcererTeleport`): server-stamped like forcedRedraw, off by default.
// ---------------------------------------------------------------------------
describe("sorcererTeleport (server-stamped, off by default)", () => {
  const ORIGINAL = process.env.SORCERER_TELEPORT_ENABLED;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.SORCERER_TELEPORT_ENABLED;
    else process.env.SORCERER_TELEPORT_ENABLED = ORIGINAL;
  });

  test("unset env var ⇒ no sorcererTeleport key on the stored game", async () => {
    delete process.env.SORCERER_TELEPORT_ENABLED;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.sorcererTeleport).toBeUndefined();
  });

  test("SORCERER_TELEPORT_ENABLED=1 ⇒ every new game gets sorcererTeleport:true, with zero client involvement", async () => {
    process.env.SORCERER_TELEPORT_ENABLED = "1";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.sorcererTeleport).toBe(true);
    expect(game?.variants?.sorcererTeleport).toBe(true); // persisted so replay() rebuilds it
  });
});

// ---------------------------------------------------------------------------
// Standing traps and the Dwarf's deliberate fall (`variants.trapRules`): server-stamped, off by default.
// ---------------------------------------------------------------------------
describe("trapRules (server-stamped, off by default)", () => {
  const ORIGINAL = process.env.TRAP_RULES_ENABLED;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.TRAP_RULES_ENABLED;
    else process.env.TRAP_RULES_ENABLED = ORIGINAL;
  });

  test("unset env var ⇒ no trapRules key on the stored game", async () => {
    delete process.env.TRAP_RULES_ENABLED;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.trapRules).toBeUndefined();
  });

  test("TRAP_RULES_ENABLED=1 ⇒ every new game gets trapRules:true, with zero client involvement", async () => {
    process.env.TRAP_RULES_ENABLED = "1";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.variants?.trapRules).toBe(true);
    expect(game?.variants?.trapRules).toBe(true); // persisted so replay() rebuilds it
  });

  test("a client cannot send trapRules: the argument validator rejects the key", async () => {
    delete process.env.TRAP_RULES_ENABLED;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    await expect(
      as.mutation(api.game.newGame, { seed: 1, picks: [0], variants: { trapRules: true } as never }),
    ).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Task 2: applyAction round-trip + query authority
// ---------------------------------------------------------------------------
import { reduce, replay, driveStrangers } from "@sorcerers-cave/engine";
// `asUser` and `createGameState` are defined above (Task 1).

test("applyAction matches the local engine and logs the event", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  // The authoritative result must equal a local deterministic reduce of the same state.
  const expected = reduce(createGameState(7, [0]), { type: "move", dir: 1 }); // move North from the gateway
  const res = await as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } });
  expect(res.state).toEqual(redactState(expected.state)); // what the client is sent: no seed, no card order
  const game = await as.query(api.game.get, { id });
  expect(game?.state).toEqual(redactState(expected.state));
  expect((await stored(t, id))?.state).toEqual(expected.state); // the server keeps the whole state
  // A non-blocked action is logged.
  const logged = await t.run((ctx) =>
    ctx.db.query("gameEvents").withIndex("by_game", (q) => q.eq("gameId", id)).collect(),
  );
  expect(logged.length).toBe(1);
  expect(logged[0]!.seq).toBe(0);
});

test("applyAction returns the strangers' automatic follow-ups too, so the client can present their dice", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  // A revised-combat encounter: after the party attacks, the strangers' deployment is decided by the server in the same call.
  const base = createGameState(7, [0]);
  const enc = { ...base, phase: "encounter" as const, strangers: [10], treasures: [], variants: { ...base.variants, combatRevision: true } };
  await t.run((ctx) => ctx.db.patch(id, { state: enc as never }));
  const mine = reduce(enc, { type: "attack" });
  const driven = driveStrangers(mine.state);
  expect(driven.applied.length).toBeGreaterThan(0);
  const res = await as.mutation(api.game.applyAction, { id, action: { type: "attack" } });
  expect(res.events).toEqual([...mine.events, ...driven.applied.flatMap((a) => a.events)]);
});

test("applyAction accepts a resolveRound action carrying matches (arg validator)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  // Regression: the action validator rejected the resolveRound `matches` field. It must be accepted
  // (the engine then no-ops it in the explore phase — we only assert the mutation doesn't throw).
  await expect(as.mutation(api.game.applyAction, {
    id, action: { type: "resolveRound", matches: [{ front: [0], backers: [], strangers: [0] }] },
  })).resolves.toBeDefined();
});

test("applyAction accepts a chooseQuarrel action carrying the chosen members (arg validator)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  // Not in a quarrel, so the engine blocks it: what matters is that the validator lets it reach the engine.
  const res = await as.mutation(api.game.applyAction, { id, action: { type: "chooseQuarrel", members: [0] } });
  expect(res.events).toEqual([{ type: "blocked" }]);
});

test("applyAction accepts a spareSorcerer action carrying its destination area (arg validator)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  // Regression: the validator had no `area` field, so the teleport destination never reached the engine
  // and the Sorcerer's terms came straight back. (The engine no-ops it outside the sorcerer phase.)
  await expect(as.mutation(api.game.applyAction, { id, action: { type: "spareSorcerer", area: 0 } })).resolves.toBeDefined();
});

test("an illegal action is a no-op and is not logged", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  const before = await as.query(api.game.get, { id });
  const res = await as.mutation(api.game.applyAction, { id, action: { type: "attack" } }); // illegal in explore
  expect(res.events).toEqual([{ type: "blocked" }]);
  const after = await as.query(api.game.get, { id });
  expect(after?.state).toEqual(before?.state); // unchanged
  const logged = await t.run((ctx) =>
    ctx.db.query("gameEvents").withIndex("by_game", (q) => q.eq("gameId", id)).collect(),
  );
  expect(logged.length).toBe(0); // blocked no-op not logged
});

test("a non-owner cannot read or mutate another player's game (IDOR guard)", async () => {
  const t = convexTest(schema, modules);
  const owner = await asUser(t);
  const id = await owner.as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  const attacker = await asUser(t);
  expect(await attacker.as.query(api.game.get, { id })).toBeNull();               // can't read
  await expect(attacker.as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } }))
    .rejects.toThrow(/Forbidden/);                                                // can't mutate
});

test("quitting finishes the game", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  await as.mutation(api.game.applyAction, { id, action: { type: "quit" } });
  const game = await as.query(api.game.get, { id });
  expect(game?.status).toBe("finished");
});

test("a finished game accepts no more changes", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  await as.mutation(api.game.applyAction, { id, action: { type: "quit" } });
  const res = await as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } });
  expect(res.events).toEqual([]);
});

// ---------------------------------------------------------------------------
// Save / resume by four-letter code
// ---------------------------------------------------------------------------

test("newGame allocates a unique four-uppercase-letter code", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id1 = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  const id2 = await as.mutation(api.game.newGame, { seed: 2, picks: [0] });
  const g1 = await as.query(api.game.get, { id: id1 });
  const g2 = await as.query(api.game.get, { id: id2 });
  expect(g1?.code).toMatch(/^[A-Z]{4}$/);
  expect(g2?.code).toMatch(/^[A-Z]{4}$/);
  expect(g1?.code).not.toBe(g2?.code);
});

test("save returns the game's resume code", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  const code = await as.mutation(api.game.save, { id });
  expect(code).toMatch(/^[A-Z]{4}$/);
  const game = await as.query(api.game.get, { id });
  expect(game?.code).toBe(code);
  const row = await t.run((ctx) => ctx.db.get(id));
  expect(row?.savedAt).toBe(row?.updatedAt); // marks it as put away for the admin Live games list
});

test("resumeByCode restores the owner's saved game (and normalises input)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  const code = await as.mutation(api.game.save, { id });
  expect(await as.mutation(api.game.resumeByCode, { code })).toBe(id);
  // Whitespace and lowercase input are normalised.
  expect(await as.mutation(api.game.resumeByCode, { code: ` ${code.toLowerCase()} ` })).toBe(id);
});

test("resumeByCode is owner-scoped: a guessed code cannot hijack another player's game", async () => {
  const t = convexTest(schema, modules);
  const owner = await asUser(t);
  const id = await owner.as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  const code = await owner.as.mutation(api.game.save, { id });

  const attacker = await asUser(t);
  expect(await attacker.as.mutation(api.game.resumeByCode, { code })).toBeNull(); // not their game
  // …and ownership is untouched: the owner can still resume it.
  expect(await owner.as.mutation(api.game.resumeByCode, { code })).toBe(id);
});

test("resumeByCode returns null for an unknown code", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  expect(await as.mutation(api.game.resumeByCode, { code: "ZZZZ" })).toBeNull();
});

// ---------------------------------------------------------------------------
// game-move-log: initial conditions persisted + downloadable move log
// ---------------------------------------------------------------------------

test("newGame persists the seed and picks so the game can be replayed from scratch", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 123, picks: [6, 4] }); // Woman + Priest
  const game = await as.query(api.game.get, { id });
  expect((await stored(t, id))?.seed).toBe(123);
  expect((await stored(t, id))?.picks).toEqual([6, 4]);
  expect(game?.picks).toEqual([6, 4]);
  expect(game?.seed).toBeUndefined(); // the client is not told the seed of a game it is playing
});

test("log returns the game's initial conditions and its ordered, self-contained move records", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  await as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } }); // North — logged
  await as.mutation(api.game.applyAction, { id, action: { type: "attack" } });        // illegal → blocked, NOT logged
  expect(await as.query(api.game.log, { id })).toBeNull();                            // still being played: the log would give away the seed
  await finish(as, id);

  const log = await as.query(api.game.log, { id });
  expect(log?.game.seed).toBe(7);
  expect(log?.game.picks).toEqual([0]);
  expect(log?.game.code).toBeTruthy();
  expect(log?.moves.length).toBe(2);                                  // the move and the quit; the blocked attack is absent
  expect(log?.moves[0]!.seq).toBe(0);
  expect(log?.moves[0]!.action).toEqual({ type: "move", dir: 1 });
  expect(Array.isArray(log?.moves[0]!.events)).toBe(true);

  // The log is self-contained: seed + picks + actions replay to the authoritative state.
  const frames = replay(7, [0], log!.moves.map((m) => m.action));
  expect(frames[frames.length - 1]!.state).toEqual((await stored(t, id))?.state);
});

test("the replay of a game still being played is not served by code, and its row hides the seed (nothing to play ahead with)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 11, picks: [0] });
  const code = await as.mutation(api.game.save, { id });
  expect(await as.query(api.game.replayByCode, { code })).toBeNull();
  expect(await t.query(api.game.replayByCode, { code })).toBeNull();
  expect(await as.query(api.game.log, { id })).toBeNull();
  const served = JSON.stringify([await as.query(api.game.get, { id }), await as.query(api.game.listMine, {})]);
  const real = (await stored(t, id))!;
  expect(served).not.toContain(JSON.stringify(real.state.seed));
  expect(served).not.toContain(JSON.stringify(real.state.largePack));
  expect(served).not.toContain(JSON.stringify(real.state.smallPack));
  await finish(as, id);
  expect((await as.query(api.game.replayByCode, { code }))?.replayable).toBe(true); // once it is over it is the shareable replay
});

test("a multiplayer game is not readable or playable through the solo functions (its state is not a solo state)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  vi.stubEnv("ANTHROPIC_API_KEY", ""); // this test is not about name screening (storyAdmin.test.ts re-runs it with a key and a stubbed fetch)
  const { gameId } = await as.action(api.multiplayer.createMultiplayer, { partyName: "Hosts", color: "red" });
  vi.unstubAllEnvs();
  expect(await as.query(api.game.get, { id: gameId })).toBeNull();
  expect(await as.query(api.game.log, { id: gameId })).toBeNull();
  expect(await as.query(api.game.listMine, {})).toEqual([]);
  await expect(as.mutation(api.game.applyAction, { id: gameId, action: { type: "quit" } })).rejects.toThrow();
});

test("log is owner-scoped (IDOR guard)", async () => {
  const t = convexTest(schema, modules);
  const owner = await asUser(t);
  const id = await owner.as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  const intruder = await asUser(t);
  expect(await intruder.as.query(api.game.log, { id })).toBeNull();
});

// ---------------------------------------------------------------------------
// Replay-by-code (spec docs/requirements/2026-07-10-replay-by-code-feature-spec.md, §RB-1/§RB-2)
// Deliberately shareable: NOT owner-scoped (decision §RB-6-3), carries no owner PII.
// ---------------------------------------------------------------------------

test("a maintainer can replay a game still in progress; a player or an ordinary admin cannot", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const { as: admin } = await asUser(t, ["SYSTEM"]);
  const { as: analyst } = await asUser(t, ["ANALYTICS"]);
  const id = await as.mutation(api.game.newGame, { seed: 11, picks: [0] });
  const code = await as.mutation(api.game.save, { id });
  expect(await as.query(api.game.replayByCode, { code })).toBeNull(); // the public one still refuses it
  await expect(as.query(api.game.adminReplayByCode, { code })).rejects.toThrow(); // a player may not
  await expect(analyst.query(api.game.adminReplayByCode, { code })).rejects.toThrow(); // nor may a role other than SYSTEM
  const bundle = await admin.query(api.game.adminReplayByCode, { code: code.toLowerCase() });
  expect(bundle).toMatchObject({ replayable: true, game: { code, seed: 11, status: "active" } });
  expect(await admin.query(api.game.adminReplayByCode, { code: "ZZZZ" })).toBeNull();
  expect(await t.query(internal.game.maintainerReplay, { code })).toMatchObject({ game: { seed: 11 } });
});

test("replayByCode returns null for an unknown code", async () => {
  // RB-1-1: read-only query, null when no eligible game matches.
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  expect(await as.query(api.game.replayByCode, { code: "ZZZZ" })).toBeNull();
});

test("replayByCode normalises 'abcd' to 'ABCD'", async () => {
  // RB-1-2: trim().toUpperCase() + by_code index, mirroring resumeByCode.
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  await finish(as, id);
  const code = await as.mutation(api.game.save, { id });
  const bundle = await as.query(api.game.replayByCode, { code: ` ${code.toLowerCase()} ` });
  expect(bundle).not.toBeNull();
  expect(bundle?.game.code).toBe(code);
});

test("replayByCode returns the bundle for a game the caller does NOT own", async () => {
  // RB-1-3: shareable-by-code — no ownership guard (decision §RB-6-3).
  const t = convexTest(schema, modules);
  const owner = await asUser(t);
  const id = await owner.as.mutation(api.game.newGame, { seed: 5, picks: [0] });
  await finish(owner.as, id);
  const code = await owner.as.mutation(api.game.save, { id });
  const stranger = await asUser(t);
  const bundle = await stranger.as.query(api.game.replayByCode, { code });
  expect(bundle).not.toBeNull();
  expect(bundle?.game.seed).toBe(5);
  // …and an unauthenticated caller gets it too (it is a share link, not an account feature).
  expect(await t.query(api.game.replayByCode, { code })).not.toBeNull();
});

test("replayByCode bundle carries no ownerId or user PII", async () => {
  // RB-1-7: reachable by anyone with the code, so no owner identity in the bundle.
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  await finish(as, id);
  const code = await as.mutation(api.game.save, { id });
  const bundle = await as.query(api.game.replayByCode, { code });
  const flat = JSON.stringify(bundle);
  expect(flat).not.toContain("ownerId");
  expect(flat).not.toContain("email");
  expect(bundle?.game).toEqual({
    code,
    seed: 1,
    picks: [0],
    color: null,
    status: "finished",
    createdAt: expect.any(Number),
  });
});

test("replayByCode bundle carries seed, picks and ordered moves", async () => {
  // RB-1-4: self-contained bundle in the shape `log` already returns.
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 7, picks: [0] });
  await as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } });
  await as.mutation(api.game.applyAction, { id, action: { type: "attack" } }); // blocked → not logged
  await finish(as, id);
  const code = await as.mutation(api.game.save, { id });
  const bundle = await as.query(api.game.replayByCode, { code });
  expect(bundle?.replayable).toBe(true);
  expect(bundle?.game.seed).toBe(7);
  expect(bundle?.game.picks).toEqual([0]);
  expect(bundle?.moves.map((m) => m.seq)).toEqual([0, 1]); // seq order (the move, then the quit), blocked no-op absent
  expect(bundle?.moves[0]!.action).toEqual({ type: "move", dir: 1 });
  expect(Array.isArray(bundle?.moves[0]!.events)).toBe(true);
});

test("replayByCode flags a pre-logging game as unreplayable", async () => {
  // RB-1-5: seed/picks null (pre-logging row) → bundle still returned, flagged not reconstructable.
  const t = convexTest(schema, modules);
  const { as, userId } = await asUser(t);
  await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.db.insert("games", {
      ownerId: userId,
      code: "OLDG",
      state: createGameState(1, [0]),
      status: "finished",
      createdAt: now,
      updatedAt: now,
    });
  });
  const bundle = await as.query(api.game.replayByCode, { code: "OLDG" });
  expect(bundle).not.toBeNull();
  expect(bundle?.replayable).toBe(false);
  expect(bundle?.game.seed).toBeNull();
  expect(bundle?.game.picks).toBeNull();
});

test("replayByCode does not replay a multi game", async () => {
  // RB-1-6: solo only in this milestone — mode "multi" resolves to null.
  const t = convexTest(schema, modules);
  const { as, userId } = await asUser(t);
  await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.db.insert("games", {
      ownerId: userId,
      code: "MULT",
      mode: "multi",
      seed: 1,
      picks: [0],
      state: createGameState(1, [0]),
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  });
  expect(await as.query(api.game.replayByCode, { code: "MULT" })).toBeNull();
});

// ---------------------------------------------------------------------------
// Extension kit (SC-EXT-29, design US-01/§1.1): variants persist and round-trip through
// save/log/replayByCode so a kit-on game's code reproduces it; a code without the flag decodes
// kit-off (backward compat — every pre-kit row is unaffected).
// ---------------------------------------------------------------------------

test("newGame accepts a kit-only pick only when variants.extensionKit is set (server-side authority)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  // Witch (id 18) is unselectable without the kit — mirrors the client's PartySelect validation.
  await expect(as.mutation(api.game.newGame, { seed: 1, picks: [18] })).rejects.toThrow();
  await expect(as.mutation(api.game.newGame, { seed: 1, picks: [18], variants: { extensionKit: false } })).rejects.toThrow();
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [18], variants: { extensionKit: true } });
  const game = await as.query(api.game.get, { id });
  expect(game?.variants).toEqual({ extensionKit: true });
  expect(game?.state.variants).toEqual({ extensionKit: true });
  expect((await stored(t, id))?.state).toEqual(createGameState(1, [18], { extensionKit: true }));
});

test("newGame with no variants stays byte-identical to today (variants absent on the row)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  const game = await as.query(api.game.get, { id });
  expect(game?.variants).toBeUndefined();
  expect(game?.state.variants).toBeUndefined();
});

test("newGame with an explicit variants: undefined key (the real PartySelect/GameScreen call shape when the kit toggle is off) behaves identically to omitting it", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0], variants: undefined });
  const game = await as.query(api.game.get, { id });
  expect(game?.variants).toBeUndefined();
  expect(game?.state.variants).toBeUndefined();
});

test("log and replayByCode return variants so the client's replay() reconstructs a kit-on game", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 9, picks: [18, 20], variants: { extensionKit: true } }); // Witch + Wolf
  await as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } });
  await finish(as, id);
  const code = await as.mutation(api.game.save, { id });

  const log = await as.query(api.game.log, { id });
  expect(log?.game.variants).toEqual({ extensionKit: true });
  const frames = replay(log!.game.seed!, log!.game.picks!, log!.moves.map((m) => m.action), log!.game.variants);
  expect(frames[frames.length - 1]!.state).toEqual((await stored(t, id))?.state);

  const bundle = await as.query(api.game.replayByCode, { code });
  expect(bundle?.game.variants).toEqual({ extensionKit: true });
});

test("save/resume round-trips variants: a kit-on game's state.variants survives a save + resumeByCode + get load", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [18, 20], variants: { extensionKit: true } });
  const code = await as.mutation(api.game.save, { id });
  const resumedId = await as.mutation(api.game.resumeByCode, { code });
  const game = await as.query(api.game.get, { id: resumedId! });
  expect(game?.variants).toEqual({ extensionKit: true });
  expect(game?.state.variants).toEqual({ extensionKit: true });
});

test("replayByCode omits variants for a kit-off game — decodes kit-off same as an old, pre-kit code", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
  await finish(as, id);
  const code = await as.mutation(api.game.save, { id });
  const bundle = await as.query(api.game.replayByCode, { code });
  expect(bundle?.game.variants).toBeUndefined();
  // The PII-shape test above pins the exact object for a kit-off game with no `variants` key
  // present in a literal comparison — undefined here composes with that guarantee (toEqual ignores
  // undefined-valued keys), so this stays additive rather than a re-assertion of that test.
});

test("replayByCode log replays to the stored final state", async () => {
  // RB-2-1 + RB-2-2: replay(seed, picks, actions) — last frame deep-equals the persisted state.
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 42, picks: [6, 4] }); // Woman + Priest
  await as.mutation(api.game.applyAction, { id, action: { type: "move", dir: 1 } });
  await as.mutation(api.game.applyAction, { id, action: { type: "quit" } });
  const code = await as.mutation(api.game.save, { id });
  const bundle = await as.query(api.game.replayByCode, { code });
  const frames = replay(bundle!.game.seed!, bundle!.game.picks!, bundle!.moves.map((m) => m.action));
  // RB-2-3 invariant: moves.length + 1 frames, frame 0 the untouched deal.
  expect(frames.length).toBe(bundle!.moves.length + 1);
  expect(frames[0]!.action).toBeNull();
  expect(frames[frames.length - 1]!.state).toEqual((await stored(t, id))?.state);
});

// ---------------------------------------------------------------------------
// Test Mode: startTestGame
// ---------------------------------------------------------------------------
describe("startTestGame", () => {
  test("creates a testMode:true game for a TEST-role user", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    const id = await as.mutation(api.game.startTestGame, { seed: 1, picks: [0] });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.testMode).toBe(true);
  });

  test("refuses a user with no roles (an ordinary player) and creates no game", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    await expect(as.mutation(api.game.startTestGame, { seed: 1, picks: [0] })).rejects.toThrow("Forbidden");
    const mine = await as.query(api.game.listMine, {});
    expect(mine).toHaveLength(0);
  });

  test("refuses a user holding only other roles", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asUser(t, ["ANALYTICS", "USER"]);
    await expect(as.mutation(api.game.startTestGame, { seed: 1, picks: [0] })).rejects.toThrow("Forbidden");
  });

  test("SYSTEM implies TEST", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asUser(t, ["SYSTEM"]);
    const id = await as.mutation(api.game.startTestGame, { seed: 1, picks: [0] });
    expect((await as.query(api.game.get, { id }))?.state.testMode).toBe(true);
  });

  test("applyAction accepts testForceDie/testForceAllDice's value field (arg validator, SC-Test-10)", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    const id = await as.mutation(api.game.startTestGame, { seed: 7, picks: [0] });
    // Regression: the hand-maintained actionValidator was never updated for the Next Roll Selector
    // (SC-Test-10) — every real testForceDie/testForceAllDice dispatch was silently rejected
    // server-side with an ArgumentValidationError on the extra `value` field, even though the engine
    // and the TestControlsPanel UI both fully supported it (neither other test suite calls through
    // this mutation, so the gap was invisible until exercised end to end).
    await expect(as.mutation(api.game.applyAction, {
      id, action: { type: "testForceDie", value: 6 },
    })).resolves.toBeDefined();
    const game = await as.query(api.game.get, { id });
    expect(game?.state.testNextDie).toBe(6);

    await expect(as.mutation(api.game.applyAction, {
      id, action: { type: "testForceAllDice", value: 3 },
    })).resolves.toBeDefined();
    const game2 = await as.query(api.game.get, { id });
    expect(game2?.state.testAllDiceRoll).toBe(3);
  });

  test("applyAction accepts the shared-chest actions' fields (arg validator)", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    const id = await as.mutation(api.game.startTestGame, { seed: 7, picks: [0] });
    // The engine refuses these on a fresh game (no chest to share); the point is that the hand-maintained actionValidator admits their shape.
    await expect(as.mutation(api.game.applyAction, {
      id, action: { type: "setChestShares", source: { floor: 0 }, shares: [{ mi: 0, kg: 50 }, { mi: 1, kg: 50 }] },
    })).resolves.toBeDefined();
    await expect(as.mutation(api.game.applyAction, { id, action: { type: "setChestShares", source: { chest: 1 }, shares: [{ mi: 0, kg: 100 }] } })).resolves.toBeDefined();
    await expect(as.mutation(api.game.applyAction, { id, action: { type: "setChestShares", source: { member: 0 }, shares: [{ mi: 0, kg: 100 }] } })).resolves.toBeDefined();
    await expect(as.mutation(api.game.applyAction, { id, action: { type: "dropChest", chest: 1 } })).resolves.toBeDefined();
  });

  test("requires authentication", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(api.game.startTestGame, { seed: 1, picks: [0] })).rejects.toThrow("Unauthenticated");
  });

  // Test Mode party selection (docs/requirements/test-mode/2026-09-13-test-mode-party-selection.md):
  // no budget or per-creature stock ceiling — a scripted scenario can seat any party.
  test("allows an over-budget, over-stock party (Test Mode has no party limits)", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    const picks = [0, 0, 4, 4]; // two Heroes + two Priests: over stock and over the 6-point budget
    const id = await as.mutation(api.game.startTestGame, { seed: 1, picks });
    const game = await as.query(api.game.get, { id });
    expect(game?.state.party.map((m: { creatureId: number }) => m.creatureId)).toEqual(picks);
  });
});

// ---------------------------------------------------------------------------
// Test Mode: restoreTestScenario (save/restore a test scenario for bug reports)
// ---------------------------------------------------------------------------
describe("restoreTestScenario", () => {
  test("forks a test-mode game into a new, differently-owned game with a new code", async () => {
    const t = convexTest(schema, modules);
    const owner = await asTester(t);
    const id = await owner.as.mutation(api.game.startTestGame, { seed: 1, picks: [0] });
    await owner.as.mutation(api.game.applyAction, { id, action: { type: "testForceReaction", outcome: "friendly" } });
    const code = await owner.as.mutation(api.game.save, { id });

    // Deliberately a DIFFERENT user — restoring is open-by-code, not owner-scoped (unlike resumeByCode).
    const other = await asTester(t);
    const restored = await other.as.mutation(api.game.restoreTestScenario, { code });
    expect(restored.code).not.toBe(code);

    const newGameRow = await other.as.query(api.game.get, { id: restored.id });
    expect(newGameRow?.ownerId).toBe(other.userId);
    expect(newGameRow?.state.testMode).toBe(true);
    expect(newGameRow?.state.testNextReaction).toBe("friendly"); // the armed override carries over faithfully

    // The new code's own log is internally consistent (replayable from scratch), carrying the
    // SAME player action that led to whatever is being reported — not just a bare snapshot.
    const originalLog = await owner.as.query(api.game.log, { id });
    const newLog = await other.as.query(api.game.log, { id: restored.id });
    expect(newLog?.moves).toEqual(originalLog?.moves);
    expect(newLog?.game.testMode).toBe(true);
  });

  test("rejects restoring a game that is not in Test Mode", async () => {
    const t = convexTest(schema, modules);
    const owner = await asUser(t);
    const id = await owner.as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const code = await owner.as.mutation(api.game.save, { id });

    const other = await asTester(t);
    await expect(other.as.mutation(api.game.restoreTestScenario, { code })).rejects.toThrow("Only a Test Mode scenario");
  });

  test("rejects an unknown code", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    await expect(as.mutation(api.game.restoreTestScenario, { code: "ZZZZ" })).rejects.toThrow("No game with that code");
  });

  test("rejects a multiplayer game", async () => {
    const t = convexTest(schema, modules);
    const owner = await asUser(t);
    await t.run((ctx) =>
      ctx.db.insert("games", {
        ownerId: owner.userId, code: "MPMP", mode: "multi", state: { testMode: true },
        status: "active", createdAt: 0, updatedAt: 0,
      }),
    );
    const other = await asTester(t);
    await expect(other.as.mutation(api.game.restoreTestScenario, { code: "MPMP" })).rejects.toThrow("Multiplayer");
  });

  test("requires authentication", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(api.game.restoreTestScenario, { code: "ABCD" })).rejects.toThrow("Unauthenticated");
  });

  test("refuses a user without the TEST role, even for a real scenario code", async () => {
    const t = convexTest(schema, modules);
    const owner = await asTester(t);
    const id = await owner.as.mutation(api.game.startTestGame, { seed: 1, picks: [0] });
    const code = await owner.as.mutation(api.game.save, { id });
    const player = await asUser(t);
    await expect(player.as.mutation(api.game.restoreTestScenario, { code })).rejects.toThrow("Forbidden");
  });
});

// ---------------------------------------------------------------------------
// Test Mode: replay() threads testMode through (SC-Test-1) — mirrors the variants-threading
// tests above (log and replayByCode return variants...), since testMode needs the exact same
// treatment: surfaced on the log/replayByCode bundles and passed as replay()'s 5th argument.
// ---------------------------------------------------------------------------
describe("log/replayByCode surface testMode, and replay() reproduces a test-mode game's overrides", () => {
  test("bundle.game.testMode is true for a test-mode game, and replay() reproduces the queued override", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asTester(t);
    const id = await as.mutation(api.game.startTestGame, { seed: 1, picks: [0] });
    // testForceReaction needs no particular phase (only the testMode gate) — arming testNextReaction
    // is exactly the divergence a testMode-blind replay would silently drop (it would come back
    // `blocked`, leaving testNextReaction unset, instead of arming it).
    await as.mutation(api.game.applyAction, { id, action: { type: "testForceReaction", outcome: "friendly" } });
    const code = await as.mutation(api.game.save, { id });

    const log = await as.query(api.game.log, { id });
    expect(log?.game.testMode).toBe(true);
    const bundle = await as.query(api.game.replayByCode, { code });
    expect(bundle?.game.testMode).toBe(true);

    const frames = replay(log!.game.seed!, log!.game.picks!, log!.moves.map((m) => m.action), log!.game.variants, log!.game.testMode);
    const game = await stored(t, id);
    // The real regression: without threading testMode into newGame, the replayed testForceReaction
    // comes back `blocked` and testNextReaction never arms, diverging from the persisted state.
    expect(frames[frames.length - 1]!.state).toEqual(game?.state);
    expect((game?.state as { testNextReaction?: string }).testNextReaction).toBe("friendly");
  });

  test("bundle.game.testMode is undefined for an ordinary (non-test) game", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    const code = await as.mutation(api.game.save, { id });
    const log = await as.query(api.game.log, { id });
    expect(log?.game.testMode).toBeUndefined();
    const bundle = await as.query(api.game.replayByCode, { code });
    expect(bundle?.game.testMode).toBeUndefined();
  });
});

test("newGame accepts variants.sibyl, stores it and deals the Sibyl into the pile", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 3, picks: [0], variants: { sibyl: true } });
  const game = await stored(t, id); // the whole row: the client is not sent the pack
  expect((game?.state as { variants?: { sibyl?: boolean } }).variants?.sibyl).toBe(true);
  expect(((game?.state as { smallPack: number[] }).smallPack).filter((c) => c === 121)).toHaveLength(1);
});

test("applyAction accepts examineArea's area field (arg validator)", async () => {
  const t = convexTest(schema, modules);
  const { as } = await asUser(t);
  const id = await as.mutation(api.game.newGame, { seed: 3, picks: [0], variants: { sibyl: true } });
  await expect(as.mutation(api.game.applyAction, { id, action: { type: "examineArea", area: 0 } })).resolves.toBeDefined();
});

// ---------------------------------------------------------------------------
// Pluggable stranger strategy (stages 1-2, docs/requirements/combat/2026-10-11-pluggable-stranger-combat.md):
// server-stamped from a Convex-only env var, never client-settable, and a client can never forge the strangers' decision.
// ---------------------------------------------------------------------------
describe("strangerLevel (the strangers' strategy)", () => {
  const ORIGINAL = process.env.STRANGER_STRATEGY;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.STRANGER_STRATEGY;
    else process.env.STRANGER_STRATEGY = ORIGINAL;
  });

  test("unset ⇒ nothing is stamped (every existing game and recording is unchanged)", async () => {
    delete process.env.STRANGER_STRATEGY;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const game = await as.query(api.game.get, { id: await as.mutation(api.game.newGame, { seed: 1, picks: [0] }) });
    expect(game?.state.variants?.strangerLevel).toBeUndefined();
    expect(game?.variants?.strangerLevel).toBeUndefined();
  });

  test("a registered strategy id is stamped on the game and its state; an unknown id is ignored", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    process.env.STRANGER_STRATEGY = "standard";
    const on = await as.query(api.game.get, { id: await as.mutation(api.game.newGame, { seed: 1, picks: [0] }) });
    expect(on?.state.variants?.strangerLevel).toBe("standard");
    expect(on?.variants?.strangerLevel).toBe("standard");
    process.env.STRANGER_STRATEGY = "no-such-strategy";
    const off = await as.query(api.game.get, { id: await as.mutation(api.game.newGame, { seed: 1, picks: [0] }) });
    expect(off?.state.variants?.strangerLevel).toBeUndefined();
  });

  test("a client cannot choose it: the newGame variants validator has no such key", async () => {
    delete process.env.STRANGER_STRATEGY;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    await expect(as.mutation(api.game.newGame, { seed: 1, picks: [0], variants: { strangerLevel: "standard" } as never })).rejects.toThrow();
  });

  test("a forged strangers action is rejected on the public solo path", async () => {
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    await expect(as.mutation(api.game.applyAction, { id, action: { type: "strangersAssignArtefacts" } })).rejects.toThrow(/stranger/i);
  });

  test("a fight on a strategy game is decided inside the same call and both actions are logged", async () => {
    process.env.STRANGER_STRATEGY = "standard";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    // Put the party in front of a Hero guarding a Sword.
    await t.run(async (ctx) => {
      const g = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { state: { ...g.state, phase: "encounter", strangers: [0, 2], treasures: [3, 5] } });
    });
    const res = await as.mutation(api.game.applyAction, { id, action: { type: "attack" } });
    expect(res.state.fight?.pending).toBeUndefined();
    expect(res.state.fight?.gear).toEqual([[3], []]);
    const logged = await t.run((ctx) => ctx.db.query("gameEvents").withIndex("by_game", (q) => q.eq("gameId", id)).collect());
    expect(logged.map((r) => r.action.type)).toEqual(["attack", "strangersAssignArtefacts"]);
    expect(logged.map((r) => r.seq)).toEqual([0, 1]);
    expect(logged[1]!.events).toContainEqual({ type: "strangerEquipped", creatureId: 0, artifact: 3 });
    expect((await as.query(api.game.get, { id }))?.state).toEqual(res.state);
  });
});

// The revised combat (`variants.combatRevision`, Peter's reformulated fighting rules): server-stamped like forcedRedraw, on by default
// (only the string "0" turns it off; the test project sets "0" so the other tests keep the original battle plan).
describe("combatRevision (server-stamped, on by default)", () => {
  const ORIGINAL = process.env.REVISED_COMBAT_ENABLED;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.REVISED_COMBAT_ENABLED;
    else process.env.REVISED_COMBAT_ENABLED = ORIGINAL;
  });

  test("unset ⇒ every new game gets combatRevision:true (the default)", async () => {
    delete process.env.REVISED_COMBAT_ENABLED;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const game = await as.query(api.game.get, { id: await as.mutation(api.game.newGame, { seed: 1, picks: [0] }) });
    expect(game?.state.variants?.combatRevision).toBe(true);
    expect(game?.variants?.combatRevision).toBe(true);
  });

  test("REVISED_COMBAT_ENABLED=0 ⇒ no combatRevision key on the stored game (the original battle plan)", async () => {
    process.env.REVISED_COMBAT_ENABLED = "0";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const game = await as.query(api.game.get, { id: await as.mutation(api.game.newGame, { seed: 1, picks: [0] }) });
    expect(game?.state.variants?.combatRevision).toBeUndefined();
    expect(game?.variants?.combatRevision).toBeUndefined();
  });

  test("REVISED_COMBAT_ENABLED=1 ⇒ every new game gets combatRevision:true, persisted so replay() rebuilds it", async () => {
    process.env.REVISED_COMBAT_ENABLED = "1";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const game = await as.query(api.game.get, { id: await as.mutation(api.game.newGame, { seed: 1, picks: [0] }) });
    expect(game?.state.variants?.combatRevision).toBe(true);
    expect(game?.variants?.combatRevision).toBe(true);
  });

  test("a client cannot choose it: the newGame variants validator has no such key", async () => {
    delete process.env.REVISED_COMBAT_ENABLED;
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    await expect(as.mutation(api.game.newGame, { seed: 1, picks: [0], variants: { combatRevision: true } as never })).rejects.toThrow();
  });

  test("the fight decisions of the revised combat pass the action validator (reduce then refuses them outside a fight)", async () => {
    process.env.REVISED_COMBAT_ENABLED = "1";
    const t = convexTest(schema, modules);
    const { as } = await asUser(t);
    const id = await as.mutation(api.game.newGame, { seed: 1, picks: [0] });
    for (const action of [
      { type: "deploy", creatures: [0] }, { type: "engage", pairs: [{ party: 0, stranger: 0 }] },
      { type: "redeploy", moves: [{ creature: 0, match: 0, back: false }] }, { type: "scroll", use: "decline" }, { type: "stay" },
    ]) {
      const r = await as.mutation(api.game.applyAction, { id, action });
      expect(r.events).toEqual([{ type: "blocked" }]);
    }
  });
});
