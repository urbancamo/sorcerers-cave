import { describe, it, expect } from "vitest";
import { HAZARD_DESERTION, HAZARD_HARPIES, HAZARD_QUARREL, type GameEvent } from "@sorcerers-cave/engine";
import { rollFromEvents } from "./rollView";

describe("rollFromEvents", () => {
  it("returns null when no reaction or combat roll happened", () => {
    expect(rollFromEvents([{ type: "moved", area: 1, level: 1 }])).toBeNull();
  });

  it("reports a Ghouls round as who fell and who fought them off, never as a victory", () => {
    const roll = (result: "partyWon" | "enemyWon" | "tie", party: string): GameEvent =>
      ({ type: "combatRoll", party, enemy: "Ghoul", partyRoll: 3, enemyRoll: 3, partyTotal: 6, enemyTotal: 5, result }) as GameEvent;
    const v = rollFromEvents([roll("partyWon", "Hero"), roll("partyWon", "Dwarf"), roll("enemyWon", "Man"), { type: "memberDied", creatureId: 5 } as GameEvent, { type: "fightWon" } as GameEvent]);
    expect(v?.title).toBe("The Ghouls");
    expect(v?.message).toBe("1 member of the party fell, 2 fought off their Ghouls.");
    expect(v?.message).not.toMatch(/victory/i);
    expect(v?.tone).toBe("bad");
    expect(rollFromEvents([roll("partyWon", "Hero")])?.message).toBe("no members of the party fell, 1 fought off a Ghoul.");
  });

  it("tells the party it may leave, or test again, after an indifferent reaction (the doorways are open for one action)", () => {
    const view = rollFromEvents([{ type: "reaction", outcome: "indifferent", roll: 3 }])!;
    expect(view.message).toBe("Indifferent — they pay you no heed. You may leave by any doorway, or test them again.");
    expect(view.tone).toBe("neutral");
  });

  it("does not offer a test again once they are indifferent for good", () => {
    const view = rollFromEvents([{ type: "reaction", outcome: "indifferent", roll: 3 }, { type: "pacified" }])!;
    expect(view.message).toBe("Indifferent again — they now ignore you for good. Go on your way.");
  });

  it("builds a single-die reaction view, with a join message on a friendly recruit", () => {
    const events: GameEvent[] = [
      { type: "reaction", outcome: "friendly", roll: 6 },
      { type: "strangersJoined", count: 1 },
    ];
    const view = rollFromEvents(events)!;
    expect(view.title).toBe("Reaction roll");
    expect(view.lanes).toHaveLength(1);
    expect(view.lanes[0]!.party).toBeUndefined();
    expect(view.lanes[0]!.enemy.value).toBe(6);
    expect(view.message).toMatch(/join your party/i);
    expect(view.tone).toBe("good");
  });

  it("reports a friendly womanless Unicorn staying to guard the chamber (no recruit) — a non-certain reaction, retained as unit coverage of the underlying view logic", () => {
    const view = rollFromEvents([
      { type: "reaction", outcome: "friendly", roll: 5 },
      { type: "strangersJoined", count: 0 },
      { type: "unicornGuards", creatureId: 13 },
    ])!;
    expect(view.message).toMatch(/guard the chamber/i);
    expect(view.tone).toBe("good");
  });

  it("a `certain` reaction (bug fix 2026-08-02: the Unicorn's die has no informational content) shows no dice overlay at all — eventNotices.ts covers it with plain text instead", () => {
    expect(rollFromEvents([
      { type: "reaction", outcome: "friendly", roll: 5, certain: true },
      { type: "strangersJoined", count: 1 },
    ])).toBeNull();
    expect(rollFromEvents([
      { type: "reaction", outcome: "indifferent", roll: 5, certain: true },
    ])).toBeNull();
  });

  it("shows an opened Treasure Chest as a single-die loot view", () => {
    const view = rollFromEvents([{ type: "chestOpened", result: 6 }])!;
    expect(view.title).toMatch(/treasure chest/i);
    expect(view.lanes).toHaveLength(1);
    expect(view.lanes[0]!.enemy.value).toBe(6);
    expect(view.message).toMatch(/gems/i);
    expect(view.tone).toBe("good");
  });

  it("reports a chest curse as a bad outcome", () => {
    const view = rollFromEvents([{ type: "chestOpened", result: 1 }])!;
    expect(view.message).toMatch(/curse/i);
    expect(view.tone).toBe("bad");
  });

  it("shows a decided casualty as a single-die view noting whether the choice was honoured", () => {
    const got = rollFromEvents([{ type: "casualtyChosen", creatureId: 0, roll: 5, gotPreference: true }])!;
    expect(got.title).toMatch(/who falls/i);
    expect(got.lanes[0]!.enemy.value).toBe(5);
    expect(got.message).toMatch(/hero/i);
    expect(got.message).toMatch(/as you chose/i);
    const not = rollFromEvents([{ type: "casualtyChosen", creatureId: 7, roll: 2, gotPreference: false }])!;
    expect(not.message).toMatch(/fate decided otherwise/i);
  });

  it("builds a party-vs-enemy combat view with both rolls and totals", () => {
    const events: GameEvent[] = [
      { type: "combatRoll", party: "Ogre", enemy: "Troll", partyRoll: 6, enemyRoll: 1, partyTotal: 12, enemyTotal: 5, result: "partyWon" },
      { type: "strangerKilled", creatureId: 7 },
      { type: "fightWon" },
    ];
    const view = rollFromEvents(events)!;
    expect(view.title).toBe("Combat round");
    expect(view.lanes).toHaveLength(1);
    expect(view.lanes[0]!.party).toMatchObject({ name: "Ogre", value: 6, total: 12, outcome: "win" });
    expect(view.lanes[0]!.enemy).toMatchObject({ name: "Troll", value: 1, total: 5, outcome: "lose" });
    expect(view.message).toMatch(/victory/i);
    expect(view.tone).toBe("good");
  });

  it("frames the Lost Ruby statue fight: win takes the ruby, loss is the statue's blow", () => {
    const win: GameEvent[] = [
      { type: "combatRoll", party: "Hero", enemy: "Statue", partyRoll: 6, enemyRoll: 1, partyTotal: 11, enemyTotal: 9, result: "partyWon" },
      { type: "rubyTaken" },
    ];
    const w = rollFromEvents(win)!;
    expect(w.title).toBe("The guardian statue");
    expect(w.lanes[0]!.enemy.name).toBe("Statue");
    // The overlay carries only the outcome; the prize wording ("You wrest the Lost Ruby… +20 points") is
    // the celebration's job (feats.ts), so it is not repeated here.
    expect(w.message).toBe("The guardian statue is overcome!");
    expect(w.message).not.toMatch(/ruby|points/i);
    expect(w.tone).toBe("good");

    const loss: GameEvent[] = [
      { type: "combatRoll", party: "Dwarf", enemy: "Statue", partyRoll: 1, enemyRoll: 6, partyTotal: 2, enemyTotal: 14, result: "enemyWon" },
      { type: "memberDied", creatureId: 7 },
      { type: "statueAroused" },
    ];
    const l = rollFromEvents(loss)!;
    expect(l.title).toBe("The guardian statue");
    expect(l.message).toMatch(/statue strikes/i);
    expect(l.tone).toBe("bad");
  });

  it("counts a deferred two-member casualty as a loss (no memberDied event yet)", () => {
    // W-Hero + Man lose the match — the death is deferred to a casualty choice, so NO memberDied
    // fires this round. The summary must still report one of yours lost (matching the lost roll).
    const events: GameEvent[] = [
      { type: "combatRoll", party: "W-Hero + Man", enemy: "Hero", partyRoll: 2, enemyRoll: 5, partyTotal: 9, enemyTotal: 10, result: "enemyWon" },
    ];
    const view = rollFromEvents(events)!;
    expect(view.message).toBe("Round resolved — 0 foe(s) down, 1 of yours lost.");
    expect(view.tone).toBe("bad");
  });

  it("does not count a death that The Ring averted", () => {
    const events: GameEvent[] = [
      { type: "combatRoll", party: "Hero", enemy: "Dragon", partyRoll: 1, enemyRoll: 6, partyTotal: 6, enemyTotal: 12, result: "enemyWon" },
      { type: "deathPrevented", creatureId: 0 },
    ];
    const view = rollFromEvents(events)!;
    expect(view.message).toBe("Round resolved — 0 foe(s) down, 0 of yours lost.");
  });

  it("shows the Whirlpool's crossing roll as a single-die overlay, dragged or safe (US-05)", () => {
    const dragged = rollFromEvents([{ type: "whirlpoolRoll", roll: 1, dragged: true }])!;
    expect(dragged.title).toBe("The Whirlpool");
    expect(dragged.lanes).toHaveLength(1);
    expect(dragged.lanes[0]!.enemy.value).toBe(1);
    expect(dragged.message).toMatch(/drags the whole party under/i);
    expect(dragged.tone).toBe("bad");
    const safe = rollFromEvents([{ type: "whirlpoolRoll", roll: 5, dragged: false }])!;
    expect(safe.message).toMatch(/wades the shallows safely/i);
    expect(safe.tone).toBe("good");
  });

  it("shows the Bell Rope's roll as a single-die overlay, one message per band (US-03)", () => {
    const vanish = rollFromEvents([{ type: "bellRoll", roll: 1, outcome: "vanish", creatureId: 0 }])!;
    expect(vanish.title).toBe("The Bell Rope");
    expect(vanish.lanes[0]!.enemy.value).toBe(1);
    expect(vanish.message).toMatch(/rope yanks hero upward/i);
    expect(vanish.message).toMatch(/never seen again/i);
    expect(vanish.tone).toBe("bad");
    const toll = rollFromEvents([{ type: "bellRoll", roll: 2, outcome: "toll", creatureId: 0 }])!;
    expect(toll.message).toMatch(/bell tolls once/i);
    expect(toll.tone).toBe("neutral");
    const stir = rollFromEvents([{ type: "bellRoll", roll: 5, outcome: "stir", creatureId: 0 }])!;
    expect(stir.message).toMatch(/two cards are drawn/i);
    expect(stir.message).toMatch(/cannot withdraw this turn/i);
  });

  // Issue #133: the Bell Rope's two extra cards included a Quarrel, and its popup showed the Quarrel card.
  it("does not put a Quarrel card on the Bell Rope's popup when the cards it drew fired a Quarrel", () => {
    const events = [{ type: "bellRoll", roll: 5, outcome: "stir", creatureId: 0 }, { type: "hazardFired", hazard: HAZARD_QUARREL }] as never[];
    const view = rollFromEvents(events)!;
    expect(view.title).toBe("The Bell Rope");
    expect(view.hazard).toBeUndefined();
  });

  // The Desertion popup showed the Harpies card when both hazards fired in one chamber and the Harpies came first.
  it("shows the Desertion card on the Desertion roll even when the Harpies fired first", () => {
    const events = [
      { type: "hazardFired", hazard: HAZARD_HARPIES },
      { type: "hazardFired", hazard: HAZARD_DESERTION },
      { type: "desertionRoll", creatureId: 7, roll: 1, deserted: true, items: [] },
    ] as never[];
    const view = rollFromEvents(events);
    expect(view?.title).toBe("Desertion");
    expect(view?.hazard).toBe(HAZARD_DESERTION);
  });

  it("shows the Crypt's roll as a single-die overlay, trap or find (US-08)", () => {
    const trap = rollFromEvents([{ type: "cryptRoll", roll: 1, outcome: "trap" }])!;
    expect(trap.title).toBe("The Crypt");
    expect(trap.message).toBe("The floor gives way! The party plunges into darkness.");
    expect(trap.tone).toBe("bad");
    const find = rollFromEvents([{ type: "cryptRoll", roll: 5, outcome: "find" }])!;
    expect(find.message).toBe("Within the crypt: gems!");
    expect(find.tone).toBe("good");
  });

  it("shows Desertion's per-ally rolls as one lane per ally, with an itemized deserters message (US-09)", () => {
    const some = rollFromEvents([
      { type: "desertionRoll", creatureId: 5, roll: 1, deserted: true, items: [1, 3] }, // Man, Gold+Sword
      { type: "desertionRoll", creatureId: 6, roll: 5, deserted: false, items: [] },     // Woman stays
    ])!;
    expect(some.title).toBe("Desertion");
    expect(some.lanes).toHaveLength(2);
    expect(some.lanes[0]).toMatchObject({ enemy: { name: "Man", value: 1, outcome: "lose" } });
    expect(some.lanes[1]).toMatchObject({ enemy: { name: "Woman", value: 5, outcome: "win" } });
    expect(some.message).toMatch(/man slips away into the dark, taking gold, magic sword/i);
    expect(some.tone).toBe("bad");

    const none = rollFromEvents([{ type: "desertionRoll", creatureId: 6, roll: 4, deserted: false, items: [] }])!;
    expect(none.message).toBe("The party holds together.");
    expect(none.tone).toBe("good");
  });

  it("says the Unicorn joins or hangs back in the dice overlay, where a notice would not be shown (GitHub #83)", () => {
    const join = rollFromEvents([{ type: "reaction", outcome: "indifferent", roll: 4 }, { type: "strangersJoined", count: 1 }, { type: "unicornJoins", count: 1 }])!;
    expect(join.message).toMatch(/Indifferent.*The Unicorn joins your party!/);
    const back = rollFromEvents([{ type: "reaction", outcome: "hostile", roll: 1 }, { type: "unicornHangsBack", count: 1 }, { type: "fightStarted", surprise: -1 }])!;
    expect(back.message).toMatch(/Hostile.*The Unicorn hangs back from the fight\./);
    const won = rollFromEvents([
      { type: "combatRoll", party: "Hero", enemy: "Man", partyRoll: 5, enemyRoll: 1, partyTotal: 10, enemyTotal: 4, result: "partyWon" } as never,
      { type: "fightWon" }, { type: "strangersJoined", count: 1 }, { type: "unicornJoins", count: 1 },
    ])!;
    expect(won.message).toBe("Victory — the foes have fallen! The Unicorn joins your party!");
    const stepped = rollFromEvents([
      { type: "combatRoll", party: "Hero", enemy: "Woman", partyRoll: 5, enemyRoll: 1, partyTotal: 10, enemyTotal: 3, result: "partyWon" } as never,
      { type: "strangerKilled" } as never, { type: "unicornStepsBack", count: 1 },
    ])!;
    expect(stepped.message).toMatch(/Round resolved.*the Unicorn steps back, indifferent/);
    // Won in the same round (the Woman fell, the rest are down): one message, not three (KQLV).
    const wonJoins = rollFromEvents([
      { type: "combatRoll", party: "W-Hero", enemy: "Woman", partyRoll: 5, enemyRoll: 1, partyTotal: 9, enemyTotal: 3, result: "partyWon" } as never,
      { type: "strangerKilled" } as never, { type: "unicornStepsBack", count: 1 }, { type: "fightWon" }, { type: "strangersJoined", count: 1 }, { type: "unicornJoins", count: 1 },
    ])!;
    expect(wonJoins.message).toBe("Victory — the foes have fallen! The Unicorn joins your party!");
    const wonStays = rollFromEvents([
      { type: "combatRoll", party: "Hero", enemy: "Woman", partyRoll: 5, enemyRoll: 1, partyTotal: 9, enemyTotal: 3, result: "partyWon" } as never,
      { type: "strangerKilled" } as never, { type: "unicornStepsBack", count: 1 }, { type: "fightWon" },
    ])!;
    expect(wonStays.message).toBe("Victory — the foes have fallen! Its Woman has fallen, and the Unicorn stays indifferent.");
  });

  it("shows Quarrel's forced duel as a side-by-side dice overlay, loser or tie (US-11)", () => {
    const duel = rollFromEvents([{ type: "quarrel", aId: 0, bId: 5, aRoll: 2, bRoll: 5, loserId: 0 }])!; // Hero vs Man
    expect(duel.title).toBe("Quarrel");
    expect(duel.lanes).toHaveLength(1);
    expect(duel.lanes[0]!.party).toBeDefined(); // side-by-side (versus) presentation
    expect(duel.lanes[0]).toMatchObject({
      enemy: { name: "Hero", value: 2, outcome: "lose" },
      party: { name: "Man", value: 5, outcome: "win" },
    });
    expect(duel.message).not.toMatch(/tempers flare|come to blows/i); // that is the stakes line, before the roll
    expect(duel.message).toMatch(/hero falls to man's fury/i);
    expect(duel.tone).toBe("bad");

    const tie = rollFromEvents([{ type: "quarrel", aId: 0, bId: 5, aRoll: 4, bRoll: 4, loserId: null }])!;
    expect(tie.message).toMatch(/pulled apart, fuming but unhurt/i);
    expect(tie.tone).toBe("good");
  });

  it("shows each Quarrel fighter's total and strength, and says when the Magic Shield nullified magic (GitHub #91/#92)", () => {
    const duel = rollFromEvents([{ type: "quarrel", aId: 8, bId: 0, aRoll: 1, bRoll: 3, loserId: 8, aFs: 2, bFs: 5, aTotal: 3, bTotal: 8, warded: [8] }])!;
    expect(duel.lanes[0]).toMatchObject({ enemy: { name: "Wizard", value: 1, total: 3, outcome: "lose" }, party: { name: "Hero", value: 3, total: 8, outcome: "win" } });
    expect(duel.message).toMatch(/Strength: Wizard 2 — magic nullified by the Magic Shield, Hero 5\./);
    // Without a Shield there is no such note, and an old event with no strengths shows none at all.
    const plain = rollFromEvents([{ type: "quarrel", aId: 0, bId: 5, aRoll: 1, bRoll: 3, loserId: 0, aFs: 5, bFs: 3, aTotal: 6, bTotal: 6 }])!;
    expect(plain.message).toMatch(/Strength: Hero 5, Man 3\./);
    expect(plain.message).not.toMatch(/Shield/);
  });

  it("shows the Elixir's draught as a single-die overlay, one message per band (US-19)", () => {
    const death = rollFromEvents([{ type: "elixirDrunk", creatureId: 0, roll: 1, outcome: "death" }])!;
    expect(death.title).toBe("The Elixir");
    expect(death.message).toBe("Hero convulses — poison!");
    expect(death.tone).toBe("bad");
    const nothing = rollFromEvents([{ type: "elixirDrunk", creatureId: 0, roll: 2, outcome: "nothing" }])!;
    expect(nothing.message).toBe("It tastes of pond water. Nothing happens.");
    expect(nothing.tone).toBe("neutral");
    const strength = rollFromEvents([{ type: "elixirDrunk", creatureId: 0, roll: 6, outcome: "strength" }])!;
    // Outcome only — "Hero feels power settle into their bones" and the +2 are the celebration's wording.
    expect(strength.message).toBe("The draught takes hold.");
    expect(strength.tone).toBe("good");
  });

  it("names a kit combatant in the Quarrel/Desertion/Bell Rope/Elixir overlays, not '?' (SC-EXT-29)", () => {
    const duel = rollFromEvents([{ type: "quarrel", aId: 16, bId: 5, aRoll: 6, bRoll: 1, loserId: 5 }])!; // Lion vs Man
    expect(duel.lanes[0]!.enemy.name).toBe("Lion");
    const bell = rollFromEvents([{ type: "bellRoll", roll: 1, outcome: "vanish", creatureId: 18 }])!; // Witch
    expect(bell.message).toMatch(/witch/i);
  });

  it("names a kit member in the Medusa gaze / Viper Pit / casualty overlays too, not '?' (review fix)", () => {
    // casualtyView, medusaView, and viperView used to index the base-only CREATURES table, so a kit
    // member (id 14-21) fell back to "A companion"/"?" instead of showing its own name.
    const gaze = rollFromEvents([
      { type: "medusaGaze", rolls: [{ creatureId: 18, roll: 2, petrified: true }] }, // Witch
    ])!;
    expect(gaze.lanes[0]!.enemy.name).toBe("Witch");

    const pit = rollFromEvents([
      { type: "viperPit", rolls: [{ creatureId: 20, roll: 1, died: true }] }, // Wolf
    ])!;
    expect(pit.lanes[0]!.enemy.name).toBe("Wolf");

    const casualty = rollFromEvents([{ type: "casualtyChosen", creatureId: 19, roll: 3, gotPreference: true }])!; // Thief
    expect(casualty.message).toMatch(/thief falls/i);
  });

  it("shows one lane per pairing and a slain message when the party falls", () => {
    const events: GameEvent[] = [
      { type: "combatRoll", party: "Dwarf", enemy: "Dragon", partyRoll: 2, enemyRoll: 6, partyTotal: 4, enemyTotal: 12, result: "enemyWon" },
      { type: "memberDied", creatureId: 7 },
      { type: "gameOver", gs: 2 },
    ];
    const view = rollFromEvents(events)!;
    expect(view.lanes).toHaveLength(1);
    expect(view.lanes[0]!.enemy.outcome).toBe("win");
    expect(view.lanes[0]!.party!.outcome).toBe("lose");
    expect(view.message).toMatch(/slain/i);
    expect(view.tone).toBe("bad");
  });

  it("explains a wipe-out caused by a lone Unicorn leaving after the last Woman fell", () => {
    const events: GameEvent[] = [
      { type: "combatRoll", party: "Woman", enemy: "Giant", partyRoll: 1, enemyRoll: 6, partyTotal: 3, enemyTotal: 13, result: "enemyWon" },
      { type: "memberDied", creatureId: 6 },
      { type: "unicornDeparted", creatureId: 13, last: true },
      { type: "gameOver", gs: 2 },
    ];
    expect(rollFromEvents(events)!.message).toMatch(/Unicorn turned indifferent and left/);
  });
});

describe("Quarrel waits for the player's roll", () => {
  it("carries a stakes line, so the dice open unthrown behind a Roll the dice button", () => {
    const duel = rollFromEvents([{ type: "quarrel", aId: 0, bId: 5, aRoll: 2, bRoll: 5, loserId: 0 }])!;
    expect(duel.stakes).toMatch(/Hero.*Man/);
  });
});

describe("rollFromEvents: the Treasure Chest's Spectre", () => {
  const ev = (...e: object[]) => e as GameEvent[];
  it("names who it slew, that it vanished and the new leader when its round is already over (game PEVO)", () => {
    const v = rollFromEvents(ev({ type: "chestOpened", result: 2 }, { type: "fightStarted", surprise: 0 }, { type: "deployed", creatures: [0], side: "strangers" },
      { type: "spectreSlew", creatureId: 1 }, { type: "spectreDeparts" }, { type: "fightWon" }, { type: "leaderChosen", creatureId: 3 }));
    expect(v?.tone).toBe("bad");
    expect(v?.message).toBe("A Spectre bursts from the chest and attacks! Its touch slays W-Hero. The Spectre disappears into the dark. Troll is now the party's leader.");
  });
  it("tells the player to defend when the fight is still on", () => {
    expect(rollFromEvents(ev({ type: "chestOpened", result: 2 }, { type: "fightStarted", surprise: 0 }))?.message).toBe("A Spectre bursts from the chest and attacks! Defend yourselves!");
  });
  it("says the Eye or the Talisman stopped it", () => {
    expect(rollFromEvents(ev({ type: "chestOpened", result: 2 }, { type: "annihilated", creatureId: 9 }))?.message).toMatch(/Eye of God destroys it/);
    expect(rollFromEvents(ev({ type: "chestOpened", result: 2 }, { type: "wardedOff", creatureId: 9 }))?.message).toMatch(/Talisman drives it off/);
  });
});

describe("rollFromEvents: every way the chest's Spectre is fended off for the round", () => {
  const ev = (...e: object[]) => e as GameEvent[];
  const open = { type: "chestOpened", result: 2 }, start = { type: "fightStarted", surprise: 0 };
  const combat = (result: string) => ({ type: "combatRoll", party: "Wizard", enemy: "Spectre", partyRoll: 4, enemyRoll: 3, partyTotal: 6, enemyTotal: 8, result });

  it("a Magic Shield stalemate: the shield holds it, then it disappears into the dark", () => {
    const v = rollFromEvents(ev(open, start, { type: "shieldStalemate", creatureIds: [9] }, { type: "spectreDeparts" }, { type: "fightWon" }));
    expect(v?.message).toBe("A Spectre bursts from the chest and attacks! The Magic Shield holds it at bay — neither side can land a blow. The Spectre disappears into the dark.");
    expect(v?.tone).toBe("good");
  });
  it("a caster holding it to a tie, or a Ring saving the bearer: it disappears into the dark", () => {
    expect(rollFromEvents(ev(open, start, combat("tie"), { type: "spectreDeparts" }))?.message).toBe("A Spectre bursts from the chest and attacks! Wizard holds it off. The Spectre disappears into the dark.");
    expect(rollFromEvents(ev(open, start, { type: "deathPrevented", creatureId: 1 }, { type: "spectreDeparts" }))?.message).toMatch(/The Ring saves W-Hero\. The Spectre disappears into the dark\.$/);
  });
  it("a caster beating it destroys it: no disappearing", () => {
    const v = rollFromEvents(ev(open, start, combat("partyWon"), { type: "strangerKilled", creatureId: 9 }, { type: "fightWon" }));
    expect(v?.message).toBe("A Spectre bursts from the chest and attacks! Wizard overcomes it. The Spectre is destroyed.");
    expect(v?.tone).toBe("good");
  });
  it("a member falling to it is bad news, and the Spectre still goes", () => {
    const v = rollFromEvents(ev(open, start, combat("enemyWon"), { type: "memberDied", creatureId: 8 }, { type: "spectreDeparts" }));
    expect(v?.message).toBe("A Spectre bursts from the chest and attacks! Wizard falls. The Spectre disappears into the dark.");
    expect(v?.tone).toBe("bad");
  });
});

describe("rollFromEvents: the chest Spectre's round resolved in a later step (deploy and engage)", () => {
  const ev = (...e: object[]) => e as GameEvent[];
  it("a fought round says the Spectre disappears into the dark", () => {
    const v = rollFromEvents(ev({ type: "combatRoll", party: "Wizard", enemy: "Spectre", partyRoll: 3, enemyRoll: 3, partyTotal: 8, enemyTotal: 8, result: "tie" }, { type: "spectreDeparts" }, { type: "fightWon" }));
    expect(v?.message).toMatch(/The Spectre disappears into the dark\.$/);
  });
});

// Issue #145: Silver, Idol, Quarrel and Desertion drawn together. Only the Desertion's dice were shown, so the leader's death went unseen.
describe("one action, several rolls", () => {
  const quarrel = { type: "quarrel", aId: 0, bId: 18, aRoll: 2, bRoll: 5, loserId: 0, aFs: 7, bFs: 6, aTotal: 9, bTotal: 11 } as GameEvent;
  const desertion = { type: "desertionRoll", creatureId: 5, roll: 1, deserted: true, items: [] } as GameEvent;
  const titles = (events: GameEvent[]) => { const out: string[] = []; for (let v = rollFromEvents(events); v; v = v.next ?? null) out.push(v.title); return out; };
  const fired = (hazard: number) => ({ type: "hazardFired", hazard }) as GameEvent;

  it("shows the Quarrel and then the Desertion, each with its own card", () => {
    const events = [fired(HAZARD_QUARREL), quarrel, fired(HAZARD_DESERTION), desertion];
    expect(titles(events)).toEqual(["Quarrel", "Desertion"]);
    const first = rollFromEvents(events)!;
    expect([first.hazard, first.next?.hazard]).toEqual([HAZARD_QUARREL, HAZARD_DESERTION]);
  });

  it("keeps the order the engine played them in, a fight round included", () => {
    const gaze = { type: "medusaGaze", rolls: [{ creatureId: 0, roll: 5, petrified: false }] } as GameEvent;
    const ghoul = { type: "combatRoll", party: "Hero", enemy: "Ghoul", partyRoll: 3, enemyRoll: 3, partyTotal: 6, enemyTotal: 5, result: "partyWon" } as GameEvent;
    expect(titles([gaze, ghoul, quarrel, desertion])).toEqual(["Medusa's gaze", "The Ghouls", "Quarrel", "Desertion"]);
  });

  it("leaves a single roll alone", () => {
    expect(titles([quarrel])).toEqual(["Quarrel"]);
    expect(rollFromEvents([quarrel])).not.toHaveProperty("next");
  });
});

// Peter's step 3: the pop-up shows how each total is made.
describe("a combat roll's sum", () => {
  const roll = { type: "combatRoll", party: "Man", enemy: "Ogre", partyRoll: 4, enemyRoll: 2, partyTotal: 12, enemyTotal: 6, result: "partyWon" } as const;
  it("spells out strength, die and bonuses for each side", () => {
    const view = rollFromEvents([{ ...roll, partyStrength: 7, enemyStrength: 5, partyMods: [{ label: "Surprise", value: 1 }], enemyMods: [{ label: "Curse", value: -1 }] }])!;
    expect(view.lanes[0]!.party!.sum).toBe("TES 7 + die 4 + 1 surprise");
    expect(view.lanes[0]!.enemy.sum).toBe("TES 5 + die 2 − 1 curse");
  });
  it("names the Ring, and says a side with no strength gets nothing from its die", () => {
    const view = rollFromEvents([{ ...roll, partyStrength: 7, enemyStrength: 0, partyMods: [{ label: "The Ring", value: 1 }], enemyMods: [] }])!;
    expect(view.lanes[0]!.party!.sum).toBe("TES 7 + die 4 + 1 Ring");
    expect(view.lanes[0]!.enemy.sum).toBe("TES 0: the die adds nothing");
  });
  it("leaves a roll without the breakdown (classic fights) showing only its total", () => {
    expect(rollFromEvents([roll])!.lanes[0]!.party!.sum).toBeUndefined();
  });
});
