import { describe, expect, it } from "vitest";
import { previewPlan, resolvePlannedRound } from "./combatPlan";
import { fightTotal } from "./combat";
import { advance, matchModifiers, matchStrength, partyContribution } from "./revisedRound";
import { makeState, inUseGear } from "./testkit";
import type { GameState } from "./state";
import type { GameEvent } from "./actions";

/**
 * GitHub #160 and #161 (game MQFN): a Magic Shield bearer facing a Spectre or Demon beside, or in front of, real magic. The Shield
 * nullifies the foe's whole attack, and a die cannot boost a side with no strength (Peter, 04-DEC-2026): nobody in the match can be
 * hurt, and anything that can hurt the foe (magic beside or behind, a Sword against a Spectre, an Axe against a Demon) kills it. A
 * bearer with no way to hurt the foe adds no strength.
 */
const W_HERO = 1, PRIEST = 4, MAN = 5, WIZARD = 8, SPECTRE = 9, DEMON = 15, WITCH = 18, OGRE = 3;
const T_SWORD = 3, T_SHIELD = 20, T_AXE = 17;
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

const behind: M = { pf: [0], pb: [1], sf: [0], sb: [] };   // #160: the bearer in front, a caster behind
const beside: M = { pf: [0, 1], pb: [], sf: [0], sb: [] }; // #161: both in front

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

/** Every seed's round: the foe's total is nothing and the party wins, whatever is rolled. */
function alwaysWins(make: (seed: number) => GameState, play: (s: GameState) => GameEvent[]) {
  for (const seed of SEEDS) {
    const s = make(seed), events = play(s);
    expect(events.find((e) => e.type === "combatRoll")).toMatchObject({ enemyTotal: 0, result: "partyWon" });
    expect(events.some((e) => e.type === "strangerKilled")).toBe(true);
    expect(events.some((e) => e.type === "memberDied")).toBe(false);
    expect(s.party.every((m) => m.status === 0)).toBe(true);
  }
}

describe.each([["Spectre", SPECTRE, T_SWORD], ["Demon", DEMON, T_AXE]])("Magic Shield bearer against a %s", (_, foe, weapon) => {
  it("#160: magic behind the bearer fights the match, and only the magic counts", () => {
    const s = revised([mem(W_HERO, [T_SHIELD]), mem(WITCH)], [foe], behind);
    expect(matchStrength(s, behind)).toMatchObject({ party: 4, strangers: 0, shieldStalemate: false });
    expect(partyContribution(s, behind, 0, false)).toBe(0);
    alwaysWins((seed) => revised([mem(W_HERO, [T_SHIELD]), mem(WITCH)], [foe], behind, { seed }), advance);
  });

  it("#161: magic beside the bearer is the whole of the party's strength, and cannot be hurt", () => {
    const s = revised([mem(W_HERO, [T_SHIELD]), mem(WIZARD)], [foe], beside);
    expect(matchStrength(s, beside)).toMatchObject({ party: 5, strangers: 0, shieldStalemate: false });
    alwaysWins((seed) => revised([mem(W_HERO, [T_SHIELD]), mem(WIZARD)], [foe], beside, { seed }), advance);
  });

  it("the matching weapon beside the bearer kills it without risk", () => {
    alwaysWins((seed) => revised([mem(W_HERO, [T_SHIELD]), mem(MAN, [weapon])], [foe], beside, { seed }), advance);
  });

  it("a bearer who also wields the matching weapon is safe and kills it", () => {
    const m: M = { pf: [0], pb: [], sf: [0], sb: [] };
    alwaysWins((seed) => revised([mem(W_HERO, [weapon, T_SHIELD])], [foe], m, { seed }), advance);
  });

  it("curses that take the party to nothing leave a tie: the die cannot lift the foe above it", () => {
    for (const seed of SEEDS) {
      const s = revised([mem(W_HERO, [T_SHIELD]), mem(PRIEST)], [foe], beside, { seed, curses: 20 });
      const events = advance(s);
      expect(events.some((e) => e.type === "memberDied" || e.type === "strangerKilled")).toBe(false);
    }
  });

  it("the itemised breakdown adds up to the same totals, with no standoff note", () => {
    for (const [party, m] of [[[mem(W_HERO, [T_SHIELD]), mem(WITCH)], behind], [[mem(W_HERO, [T_SHIELD]), mem(WIZARD)], beside]] as const) {
      const s = revised([...party], [foe], m);
      const b = matchModifiers(s, m);
      expect(b.partyBase + b.chips.filter((c) => c.side === "party" && !c.roll).reduce((a, c) => a + c.value, 0)).toBe(matchStrength(s, m).party);
      expect(b.chips.some((c) => c.label.includes("standoff"))).toBe(false);
    }
  });

  it("both fight screens are told the foe's die adds nothing", () => {
    const s = revised([mem(W_HERO, [T_SHIELD]), mem(WITCH)], [foe], behind);
    const note = "Magic Shield blocks the attack — its die adds nothing";
    expect(matchModifiers(s, behind).chips).toContainEqual({ label: note, value: 0, side: "strangers", roll: false });
    const pv = previewPlan(makeState({ phase: "fight", fight: { surprise: 0, round: 1, focus: 0 }, party: s.party, strangers: [foe] }), { matches: [{ front: [0], backers: [1], strangers: [0] }] }).matches[0]!;
    expect(pv.modifiers).toContainEqual({ label: note, value: 0, side: "enemy", roll: false });
  });

  it("the planned (legacy) round follows the same rules", () => {
    const make = (seed: number) => makeState({ phase: "fight", areas: [area], fight: { surprise: 0, round: 1, focus: 0 }, party: [mem(W_HERO, [T_SHIELD]), mem(WITCH)], strangers: [foe], seed });
    const plan = { matches: [{ front: [0], backers: [1], strangers: [0] }] };
    const pv = previewPlan(make(1), plan).matches[0]!;
    expect(pv).toMatchObject({ partyStr: 4, enemyStr: 0, stalemate: false });
    expect(pv.modifiers.some((c) => c.label.includes("standoff"))).toBe(false);
    alwaysWins(make, (st) => resolvePlannedRound(st, plan));
  });
});

describe("a die cannot boost a side with no strength", () => {
  it("a Shielded Spectre beside an Ogre: the Ogre's side still rolls and can kill the bearer", () => {
    const m: M = { pf: [0], pb: [], sf: [0, 1], sb: [] };
    const results = SEEDS.map((seed) => advance(revised([mem(W_HERO, [T_SWORD, T_SHIELD])], [SPECTRE, OGRE], m, { seed })));
    expect(results.some((ev) => ev.some((e) => e.type === "memberDied"))).toBe(true);
  });

  it("fightTotal: nothing for no strength, never below nothing, otherwise strength plus die and bonuses", () => {
    expect(fightTotal(0, 6, 1)).toBe(0);
    expect(fightTotal(4, 1, -20)).toBe(0);
    expect(fightTotal(4, 3, 1)).toBe(8);
  });
});
