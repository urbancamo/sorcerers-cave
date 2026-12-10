import { describe, it, expect } from "vitest";
import { newGame } from "./setup";
import { reduce } from "./reduce";
import { driveStrangers } from "./strangerDriver";
import { partyAction } from "./partyPlay";
import type { GameEvent } from "./actions";
import type { GameState } from "./state";

/** A real revised fight, played by the engine's own policies until the first round's dice. */
function firstRoll(over: Partial<GameState>): Extract<GameEvent, { type: "combatRoll" }> {
  for (let seed = 1; seed < 200; seed++) {
    const g: GameState = { ...newGame(seed, [5, 6]), variants: { combatRevision: true }, phase: "encounter", strangers: [2], treasures: [], ...over };
    let r = reduce(g, { type: "attack" });
    for (let i = 0; i < 30; i++) {
      const roll = r.events.find((e) => e.type === "combatRoll");
      if (roll) return roll as Extract<GameEvent, { type: "combatRoll" }>;
      const d = driveStrangers(r.state);
      const driven = d.applied.flatMap((a) => a.events).find((e) => e.type === "combatRoll");
      if (driven) return driven as Extract<GameEvent, { type: "combatRoll" }>;
      const a = partyAction(d.state);
      if (!a) break;
      r = reduce(d.state, a);
    }
  }
  throw new Error("no round was rolled");
}

describe("a revised combat roll carries the sum behind each total", () => {
  it("gives each side's strength and the bonuses on its die, which add up to the total", () => {
    const e = firstRoll({ surpriseReady: true });
    expect(e.partyMods).toContainEqual({ label: "Surprise", value: 1 });
    expect(e.enemyStrength).toBe(5);
    const sum = (mods: { value: number }[]) => mods.reduce((n, m) => n + m.value, 0);
    expect(e.partyStrength! + e.partyRoll + sum(e.partyMods!)).toBe(e.partyTotal);
    expect(e.enemyStrength! + e.enemyRoll + sum(e.enemyMods!)).toBe(e.enemyTotal);
  });
});
