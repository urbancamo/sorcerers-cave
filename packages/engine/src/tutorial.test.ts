import { describe, expect, it } from "vitest";
import { driveStrangers } from "./strangerDriver";
import { reduce } from "./reduce";
import { newGame } from "./setup";
import { scoreBreakdown } from "./score";
import { TUTORIAL_PICKS, TUTORIAL_ROUTE, tutorialAt, tutorialGame } from "./tutorial";
import type { GameEvent } from "./actions";
import type { GameState } from "./state";

// The tutorial is a fixed script (docs/requirements/tutorial): this replays it from the stacked game and pins Peter's numbers, so a
// later rules change that breaks the tutorial fails here rather than in front of a new player.

function play(upToStep = 99) {
  let state: GameState = tutorialGame();
  const events: GameEvent[] = [];
  const phases: string[] = [];
  for (const beat of TUTORIAL_ROUTE.filter((b) => b.step <= upToStep)) {
    for (const hidden of beat.before ?? []) state = reduce(state, hidden).state;
    const r = reduce(state, beat.play);
    expect(r.events.some((e) => e.type === "blocked"), JSON.stringify(beat)).toBe(false);
    events.push(...r.events);
    state = driveStrangers(r.state).state;
    phases.push(state.phase);
  }
  return { state, events, phases };
}

describe("the tutorial game", () => {
  it("is a kit game with Woman-Hero and Dwarf the revised combat and standing traps (so the real trap dialog is taught), in Test Mode", () => {
    const s = tutorialGame();
    expect(s.party.map((m) => m.creatureId)).toEqual([...TUTORIAL_PICKS]);
    expect(s.variants).toMatchObject({ extensionKit: true, combatRevision: true });
    expect(s.variants?.trapRules).toBe(true); // the Dwarf's choice is offered, as in the real game
    expect(s.testMode).toBe(true);
    expect(s.areas).toHaveLength(1); // just the Gateway
  });

  it("is the same game every time", () => {
    expect(tutorialGame()).toEqual(tutorialGame());
  });

  it("plays the whole route with every action legal", () => {
    const { state } = play();
    expect(state.phase).toBe("explore");
    expect(state.party.every((m) => m.status === 0 || m.status === 1)).toBe(true); // nobody falls
    expect(state.party).toHaveLength(3); // the Priest joined
  });

  it("meets a Spectre, withdraws, and reaches the Trap, where the Dwarf's choice is offered", () => {
    const { events, state } = play(5);
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(["drewChamber", "trapLooms"]));
    expect(state.phase).toBe("trap"); // the dialog: guided past, or fall through
    expect(play(4).state.strangers).toEqual([9]); // the Spectre
    expect(state.level).toBe(1);
  });

  it("is guided past the Trap (never falls)", () => {
    const { events, state } = play(6);
    expect(events.map((e) => e.type)).toContain("trapAvoided");
    expect(events.some((e) => e.type === "trapSprung" && (e as { deliberate?: boolean }).deliberate)).toBe(false);
    expect(state.phase).not.toBe("trap");
  });

  it("wades into the Whirlpool, is dragged down, and lands on level 2", () => {
    const { events, state } = play(6);
    expect(events.find((e) => e.type === "whirlpoolRoll")).toMatchObject({ roll: 1, dragged: true });
    expect(events.some((e) => e.type === "trapSprung")).toBe(false);
    expect(state.level).toBe(2);
  });

  it("recruits the Priest, and the Dwarf ends up wielding the Magic Axe", () => {
    const { state, events } = play(8);
    expect(events.some((e) => e.type === "strangersJoined")).toBe(true);
    const dwarf = state.party.find((m) => m.creatureId === 7)!;
    expect(dwarf.treasure).toEqual([17]);
    expect(dwarf.borne).toContain(17);
  });

  it("takes the stair up and back, creating a secret door at the far end", () => {
    const { state } = play(9);
    expect(state.secretDoors).toBe(1);
    expect(state.level).toBe(2);
  });

  it("beats the Troll 15 to 7 (party Hero 4 + Dwarf 1 + Axe 3 + Priest 2 + die 5, Troll 4+1 surprise+2)", () => {
    const rolls = play(10).events.filter((e): e is Extract<GameEvent, { type: "combatRoll" }> => e.type === "combatRoll");
    expect(rolls).toHaveLength(1);
    expect(rolls[0]).toMatchObject({ enemy: "Troll", partyRoll: 5, enemyRoll: 2, partyTotal: 15, enemyTotal: 7, result: "partyWon" });
  });

  it("beats the Witch 13 to 12 (Priest in support, surprise, and the Ring she wields)", () => {
    const rolls = play(11).events.filter((e): e is Extract<GameEvent, { type: "combatRoll" }> => e.type === "combatRoll");
    expect(rolls[1]).toMatchObject({ enemy: "Witch", partyRoll: 2, enemyRoll: 6, partyTotal: 13, enemyTotal: 12, result: "partyWon" });
  });

  it("ends in the Tomb of Kings with the Earthquake behind: the way back is gone", () => {
    const { state } = play();
    const here = state.areas[state.partyArea]!;
    expect(here.card >> 7).toBe(4); // SPECIAL_TOMB
    const back = reduce(state, { type: "withdraw" });
    expect(back.events.some((e) => e.type === "blocked")).toBe(true);
    expect(state.party.some((m) => m.treasure.includes(10))).toBe(true); // the Ring is in the party's hands
    expect(state.party.some((m) => m.treasure.includes(2))).toBe(true); // and so are the gems
  });

  it("never runs out of area cards: the cave must not be sealed as the tutorial ends", () => {
    const { state } = play();
    expect(state.largeIdx).toBe(12); // the stacked route cards, and no others
    expect(state.largePack.length - state.largeIdx).toBeGreaterThan(0);
  });

  it("is dealt from a full kit area deck, so the Deck chip reads as it would in a real game", () => {
    const real = newGame(1, [...TUTORIAL_PICKS], { extensionKit: true }).largePack;
    expect([...tutorialGame().largePack].sort((a, b) => a - b)).toEqual([...real].sort((a, b) => a - b));
  });

  it("never reaches the score table (Test Mode)", () => {
    expect(scoreBreakdown(play().state).total).toBeGreaterThan(0);
  });

  it("resumes anywhere: tutorialAt(n) is the state after n route actions (0 is the fresh game, all of them the finished route)", () => {
    expect(tutorialAt(0)).toEqual(tutorialGame());
    expect(tutorialAt(TUTORIAL_ROUTE.length)).toEqual(play().state);
    const mid = tutorialAt(10);
    expect(mid.level).toBe(2);
    // and the route carries on legally from there
    let state = mid;
    for (const beat of TUTORIAL_ROUTE.slice(10)) {
      for (const hidden of beat.before ?? []) state = reduce(state, hidden).state;
      const r = reduce(state, beat.play);
      expect(r.events.some((e) => e.type === "blocked"), JSON.stringify(beat)).toBe(false);
      state = driveStrangers(r.state).state;
    }
    expect(state).toEqual(play().state);
  });
});
