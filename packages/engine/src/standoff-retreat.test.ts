import { describe, it, expect } from "vitest";
import { reduce } from "./reduce";
import { newGame } from "./setup";
import { makeState } from "./testkit";
import { playRevisedFight } from "./headless";
import { legalActions } from "./selectors";
import { driveStrangers } from "./strangerDriver";
import { matchModifiers } from "./revisedRound";
import type { GameState } from "./state";
import type { GameAction } from "./actions";

// Bug report QOPN (25-OCT-2026, test mode, twelve Dwarfs): a Dwarf was lost in a fight, the party retreated into a Spectre and attacked, the Spectre
// slew a Dwarf and the fight was a standoff ("no match can be decided any more"). The next retreat ran into a dead end, and that left the
// party with no action at all: a failed retreat locks retreat until a round is fought, and a standoff fights no rounds.
const STEPS: GameAction[] = [
  { type: "testPlaceArea", dir: 1, special: 12 },
  { type: "testSetChamber", strangers: [0], treasures: [], hazards: [] },
  { type: "testForceReaction", outcome: "hostile" },
  { type: "move", dir: 1 },
  { type: "test" },
  { type: "deploy", creatures: [0, 2] },
  { type: "strangersEngage", strategyId: "standard", strategyVersion: 1, pairs: [{ party: 0, stranger: 0 }] },
  { type: "redeploy", moves: [{ creature: 2, match: 0, back: false }] },
  { type: "chooseCasualty", idx: 2 },
  { type: "retreat", dir: 1 },
  { type: "attack" },
  { type: "strangersDeploy", strategyId: "standard", strategyVersion: 1, creatures: [0] },
];

const C_SPECTRE = 9;

// Since GitHub #137 the Spectre is no standoff: it slays the strongest member in every round the party cannot face it, and the party is asked
// before each such round (fight on, or retreat). The QOPN lesson still holds: a retreat into a dead end must never leave the party stuck.
describe("a failed retreat against an unfightable Spectre (QOPN)", () => {
  const paused = (): GameState => {
    let s: GameState = { ...newGame(1792934533360, Array(12).fill(7), undefined, true), variants: { combatRevision: true, forcedRedraw: true, sorcererTeleport: true, trapRules: true } };
    for (const a of STEPS) s = reduce(s, a).state;
    return driveStrangers(s).state;
  };
  const living = (g: GameState) => g.party.filter((m) => m.status === 0).length;

  it("is no standoff: the party is asked before the next round, and may retreat", () => {
    const s = paused();
    expect(s.fight?.rev?.standoff).toBeFalsy();
    expect(s.fight?.pending).toEqual({ by: "party", kind: "redeploy" });
    expect(legalActions(s).filter((a) => a.type === "retreat").length).toBeGreaterThan(1);
  });

  it("after a retreat into a dead end, fights the round (another falls) and then lets the party try again", () => {
    const s = paused();
    const dead = legalActions(s).find((a) => a.type === "retreat" && reduce(s, a).events.some((e) => e.type === "deadEnd"));
    expect(dead, "this seed has a dead-end doorway to try").toBeDefined();
    let r = reduce(s, dead!);
    expect(r.state.fight?.retreatBlocked).toBe(true);
    expect(legalActions(r.state).some((a) => a.type === "retreat")).toBe(false);          // a round must be fought first
    let g = driveStrangers(r.state).state;
    if (g.fight?.pending?.by === "party") g = driveStrangers(reduce(g, { type: "redeploy", moves: [] }).state).state;   // fight on
    expect(living(g)).toBe(living(s) - 1);                                                   // the Spectre slew the strongest again
    expect(g.phase).toBe("fight");
    expect(g.fight?.retreatBlocked).toBeFalsy();
    expect(legalActions(g).some((a) => a.type === "retreat")).toBe(true);
  });
});

describe("the Magic Shield note", () => {
  it("is not shown for a Spectre nobody is facing yet, when no one carries a shield", () => {
    let s: GameState = { ...newGame(1, [7, 7]), variants: { combatRevision: true }, phase: "encounter", strangers: [C_SPECTRE], treasures: [] };
    s = reduce(s, { type: "attack" }).state;
    const bd = matchModifiers(s, { pf: [], pb: [], sf: [0], sb: [] });
    expect(bd.chips.some((c) => /shield/i.test(c.label))).toBe(false);
  });
});

// DLFW bug report: after a one-way fall (Chasm) neither withdraw nor retreat is allowed, so a standoff left the party with no action.
// Option B: with no exit, the standoff ends the fight; the strangers stay in the chamber and the party moves on by an ordinary move.
// A real standoff is a Magic Shield bearer holding off a Spectre (SC-EXT-40); an unfightable Spectre is no standoff (GitHub #137).
describe("a standoff after a one-way fall", () => {
  const SHIELD = 20;
  const fallStandoff = (): GameState => {
    const s = makeState({ phase: "encounter", strangers: [C_SPECTRE], treasures: [], fellThroughTrap: true, party: [{ creatureId: 5, status: 0, dragonKills: 0, treasure: [SHIELD], borne: [SHIELD] }], variants: { combatRevision: true }, seed: 5 });
    return playRevisedFight(reduce(s, { type: "attack" }).state).state;
  };

  it("ends the fight, leaves the strangers in the chamber, and lets the party move on", () => {
    const s = fallStandoff();
    expect(s.fight).toBe(null);
    expect(s.phase).toBe("explore");
    expect(s.strangers).toEqual([]);
    expect(s.areas[s.partyArea]!.contents).toContain(100 + C_SPECTRE);
    expect(legalActions(s).some((a) => a.type === "move")).toBe(true);
  });

  it("keeps the party's gear and marks the chamber hostile", () => {
    const s = fallStandoff();
    expect(s.hostileAreas ?? []).toContain(s.partyArea);
    expect(s.party[0]!.treasure).toContain(SHIELD);
  });

  it("a party with no magic that falls in on a Spectre is asked before every round, and cannot escape it", () => {
    let s = makeState({ phase: "encounter", strangers: [C_SPECTRE], treasures: [], fellThroughTrap: true, party: [5, 6, 7].map((c) => ({ creatureId: c, status: 0, dragonKills: 0, treasure: [] })), variants: { combatRevision: true }, seed: 5 });
    s = driveStrangers(reduce(s, { type: "attack" }).state).state;
    let asked = 0;
    while (s.fight && asked < 10) {
      expect(s.fight.pending).toEqual({ by: "party", kind: "redeploy" });
      expect(legalActions(s).some((a) => a.type === "retreat")).toBe(false);   // no way back up a fall
      asked++;
      s = driveStrangers(reduce(s, { type: "redeploy", moves: [] }).state).state;
    }
    expect(asked).toBe(2);                 // round 1 slew one; rounds 2 and 3 each asked first, then slew
    expect(s.phase).toBe("gameOver");
  });
});
