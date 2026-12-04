import { describe, expect, it } from "vitest";
import { previewPlan, resolvePlannedRound } from "./combatPlan";
import { advance, matchModifiers, matchStrength, partyContribution } from "./revisedRound";
import { makeState, inUseGear } from "./testkit";
import type { GameState } from "./state";
import type { GameEvent } from "./actions";

/**
 * GitHub #160 and #161 (game MQFN): a Magic Shield bearer facing a Spectre or Demon beside, or in front of, real magic. The bearer
 * can only hold the foe off, so adds no strength and is never killed by it (card: "neither it nor the shield bearer will be killed");
 * the magic fights the match for real, wherever it stands (ruled by MSW 2026-12-04).
 */
const W_HERO = 1, PRIEST = 4, WIZARD = 8, SPECTRE = 9, DEMON = 15, WITCH = 18;
const T_SWORD = 3, T_SHIELD = 20;
const area = { card: 31, coord: 0, faceUp: true, visited: true, contents: [] as number[], flags: 0, indiffCount: 0 };
const mem = (creatureId: number, treasure: number[] = []) => ({ creatureId, status: 0 as const, dragonKills: 0, treasure, borne: inUseGear(treasure) });
type M = { pf: number[]; pb: number[]; sf: number[]; sb: number[] };

/** A revised fight at its fight step, with one match already made. */
function revised(party: ReturnType<typeof mem>[], strangers: number[], match: M, over: Partial<GameState> = {}): GameState {
  return makeState({
    phase: "fight", areas: [area], party, strangers, variants: { combatRevision: true } as never,
    fight: { surprise: 0, round: 1, focus: 0, rev: { attacker: "party", matches: [structuredClone(match)], deployed: { party: [], strangers: [] }, step: "fight", surplusTurn: 0, progress: true, cursor: 0, killed: [] } },
    ...over,
  });
}

/** The first seed whose round in `make` is lost by the party. */
function lostRound(make: (seed: number) => GameState, play: (s: GameState) => GameEvent[]): { s: GameState; events: GameEvent[] } {
  for (let seed = 1; seed < 5000; seed++) {
    const s = make(seed), events = play(s);
    if (events.some((e) => e.type === "combatRoll" && e.result === "enemyWon")) return { s, events };
  }
  throw new Error("no seed lost the round");
}

const behind: M = { pf: [0], pb: [1], sf: [0], sb: [] };   // #160: the bearer in front, a caster behind
const beside: M = { pf: [0, 1], pb: [], sf: [0], sb: [] }; // #161: both in front

describe.each([["Spectre", SPECTRE], ["Demon", DEMON]])("Magic Shield bearer with magic against a %s", (_, foe) => {
  it("#160: magic behind the bearer fights the match, and only the magic counts", () => {
    const s = revised([mem(W_HERO, [T_SHIELD]), mem(WITCH)], [foe], behind);
    expect(matchStrength(s, behind)).toMatchObject({ party: 4, strangers: 0, shieldStalemate: false });
    expect(partyContribution(s, behind, 0, false)).toBe(0);
  });

  it("#161: magic beside the bearer is the whole of the party's strength", () => {
    const s = revised([mem(W_HERO, [T_SHIELD]), mem(WIZARD)], [foe], beside);
    expect(matchStrength(s, beside)).toMatchObject({ party: 5, strangers: 0, shieldStalemate: false });
  });

  it("the itemised breakdown adds up to the same totals, with no standoff note", () => {
    for (const [party, m] of [[[mem(W_HERO, [T_SHIELD]), mem(WITCH)], behind], [[mem(W_HERO, [T_SHIELD]), mem(WIZARD)], beside]] as const) {
      const s = revised([...party], [foe], m);
      const b = matchModifiers(s, m);
      expect(b.partyBase + b.chips.filter((c) => c.side === "party" && !c.roll).reduce((a, c) => a + c.value, 0)).toBe(matchStrength(s, m).party);
      expect(b.chips.some((c) => c.label.includes("standoff"))).toBe(false);
    }
  });

  it("a lost round with only the bearer in front kills nobody", () => {
    const { s, events } = lostRound((seed) => revised([mem(W_HERO, [T_SHIELD]), mem(WITCH)], [foe], behind, { seed }), advance);
    expect(events).toContainEqual({ type: "shieldSaved", creatureId: W_HERO });
    expect(events.some((e) => e.type === "memberDied")).toBe(false);
    expect(s.party.map((m) => m.status)).toEqual([0, 0]);
  });

  it("a lost round with a caster beside the bearer kills the caster, with no choice to make", () => {
    const { s, events } = lostRound((seed) => revised([mem(W_HERO, [T_SHIELD]), mem(PRIEST)], [foe], beside, { seed, curses: 1 }), advance);
    expect(events).toContainEqual({ type: "memberDied", creatureId: PRIEST });
    expect(s.party[0]!.status).toBe(0);
    expect(s.fight?.casualtyQueue ?? []).toEqual([]);
  });

  it("the planned (legacy) round follows the same rules", () => {
    const s = makeState({ phase: "fight", fight: { surprise: 0, round: 1, focus: 0 }, party: [mem(W_HERO, [T_SHIELD]), mem(WITCH)], strangers: [foe] });
    const plan = { matches: [{ front: [0], backers: [1], strangers: [0] }] };
    const pv = previewPlan(s, plan).matches[0]!;
    expect(pv).toMatchObject({ partyStr: 4, enemyStr: 0, stalemate: false });
    expect(pv.modifiers.some((c) => c.label.includes("standoff"))).toBe(false);
    const lost = lostRound((seed) => makeState({ phase: "fight", areas: [area], fight: { surprise: 0, round: 1, focus: 0 }, party: [mem(W_HERO, [T_SHIELD]), mem(WITCH)], strangers: [foe], seed }),
      (st) => resolvePlannedRound(st, plan));
    expect(lost.events).toContainEqual({ type: "shieldSaved", creatureId: W_HERO });
    expect(lost.s.party.map((m) => m.status)).toEqual([0, 0]);
  });
});

describe("Magic Shield bearer who can also fight the foe", () => {
  it("a Sword bearer with the Shield fights a Spectre with full strength", () => {
    const m: M = { pf: [0], pb: [], sf: [0], sb: [] };
    const s = revised([mem(W_HERO, [T_SWORD, T_SHIELD])], [SPECTRE], m);
    expect(matchStrength(s, m)).toMatchObject({ party: 6, shieldStalemate: false });
    const { events } = lostRound((seed) => revised([mem(W_HERO, [T_SWORD, T_SHIELD])], [SPECTRE], m, { seed, curses: 3 }), advance);
    expect(events).toContainEqual({ type: "memberDied", creatureId: W_HERO });
  });
});
