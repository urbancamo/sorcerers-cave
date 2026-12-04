import { describe, it, expect } from "vitest";
import {
  SPECIAL_VIPER_PIT, SPECIAL_DEEP_POOL, SPECIAL_WHIRLPOOL, SPECIAL_CHASM,
  HAZARD_MEDUSA, HAZARD_MUTINY, HAZARD_TRAP, HAZARD_EARTHQUAKE, HAZARD_DESERTION,
  DIR_DOWN, DIR_UP,
  type GameEvent,
} from "@sorcerers-cave/engine";
import { eventNotices, moveNotices, noticeTone } from "./eventNotices";

describe("stranger loadout notices", () => {
  it("announces a stranger taking up an artefact, and an invulnerable bearer vanishing with the Ring", () => {
    const took = eventNotices([{ type: "strangerEquipped", creatureId: 0, artifact: 3 }]);
    expect(took).toEqual([{ text: "The Hero snatches up the Magic Sword!", tone: "bad" }]);
    const gone = eventNotices([{ type: "strangerVanished", creatureId: 5, artifact: 10 }]);
    expect(gone).toEqual([{ text: "The Man vanishes with The Ring, leaving the rest behind.", tone: "good" }]);
  });
});

describe("Lotus Dust sleep notices", () => {
  it("tells the player a slept Dragon has woken once its two turns have lapsed", () => {
    const out = eventNotices([{ type: "sleeperWoke", creatureId: 10 }]);
    expect(out).toEqual([{ text: "The Lotus Dust has worn off — the Dragon you put to sleep is awake again.", tone: "bad" }]);
  });
});

describe("eventNotices exhaustiveness (base hardening)", () => {
  // Issue #134: bumping a known dead end on the canvas opened an "Aftermath: Nothing happens." dialog on top of the canvas's own message.
  it("moveNotices keeps a refused canvas move silent, but still reports the other events of a move", () => {
    expect(moveNotices([{ type: "blocked" }])).toEqual([]);
    expect(moveNotices([{ type: "deadEnd", dir: 4 }])).toEqual([]);
    expect(moveNotices([{ type: "blocked" }, { type: "dragonSlain" } as never]).length).toBe(eventNotices([{ type: "dragonSlain" } as never]).length);
  });

  // Issue #133: the cards a Bell Rope draws resolve normally, but its own dice popup hid a Desertion's or Quarrel's rolls and a Trap's fall.
  describe("cards drawn by a Bell Rope pull", () => {
    const stir: GameEvent = { type: "bellRoll", roll: 4, outcome: "stir", creatureId: 3 };
    it("tells a Desertion's result, which the Bell Rope's dice would hide", () => {
      const ns = eventNotices([stir, { type: "hazardFired", hazard: 5 }, { type: "desertionRoll", creatureId: 5, roll: 1, deserted: true, items: [] }]);
      expect(ns.some((n) => /^Desertion:.*slips away/i.test(n.text))).toBe(true);
    });
    it("tells a Quarrel's result", () => {
      const ns = eventNotices([stir, { type: "hazardFired", hazard: 7 }, { type: "quarrel", aId: 0, bId: 1, aRoll: 2, bRoll: 5, aTotal: 7, bTotal: 9, loserId: 0 } as GameEvent]);
      expect(ns.some((n) => /^Quarrel:/.test(n.text))).toBe(true);
    });
    it("tells of a fall into the Trap", () => {
      const ns = eventNotices([stir, { type: "hazardFired", hazard: 1 }, { type: "trapSprung", level: 2 } as GameEvent]);
      expect(ns.some((n) => /plunges a level deeper/i.test(n.text))).toBe(true);
    });
    it("adds nothing for a Desertion that did not come from a Bell Rope (its own dice show it)", () => {
      const ns = eventNotices([{ type: "hazardFired", hazard: 5 }, { type: "desertionRoll", creatureId: 5, roll: 1, deserted: true, items: [] }]);
      expect(ns.some((n) => /^Desertion:/.test(n.text))).toBe(false);
    });
  });

  it("surfaces a generic notice for a blocked action (previously silent everywhere)", () => {
    const out = eventNotices([{ type: "blocked" }]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text.length).toBeGreaterThan(0);
  });

  it("surfaces the engine's rejection reason for an illegal battle plan (previously silent)", () => {
    const out = eventNotices([{ type: "planRejected", reason: "unmatched pairing" }]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toMatch(/unmatched pairing/i);
    expect(out[0]!.tone).toBe("bad");
  });

  it("announces arrival at a special area (previously silent)", () => {
    expect(eventNotices([{ type: "enteredSpecial", special: SPECIAL_VIPER_PIT }])[0]!.text).toMatch(/viper pit/i);
    expect(eventNotices([{ type: "enteredSpecial", special: SPECIAL_DEEP_POOL }])[0]!.text).toMatch(/deep pool/i);
  });

  it("narrates a `certain` reaction in plain text instead of a dice overlay (bug fix 2026-08-02) — join case", () => {
    const out = eventNotices([
      { type: "reaction", outcome: "friendly", roll: 5, certain: true },
      { type: "strangersJoined", count: 1 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toMatch(/join your party/i);
    expect(out[0]!.tone).toBe("good");
  });

  it("narrates a womanless Unicorn as indifferent, still guarding the treasure (GitHub #37)", () => {
    const out = eventNotices([
      { type: "reaction", outcome: "indifferent", roll: 5, certain: true },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toMatch(/Indifferent.*continues to guard the treasure/i);
    expect(out[0]!.tone).toBe("neutral");
  });

  it("stays silent for a non-certain reaction — the dice overlay (rollView.ts) already covers it", () => {
    const out = eventNotices([
      { type: "reaction", outcome: "hostile", roll: 2 },
      { type: "fightStarted", surprise: -1 },
    ]);
    expect(out).toHaveLength(0);
  });

  it("reports a downed member's items spilling onto the floor (previously silent)", () => {
    const out = eventNotices([{ type: "itemsSpilled", creatureId: 0, items: [1, 2] }]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text.length).toBeGreaterThan(0);
  });

  it("stays silent for the remaining event types, which all have dedicated dice-overlay or banner UI", () => {
    const handled: GameEvent[] = [
      { type: "viperPit", rolls: [{ creatureId: 0, roll: 3, died: false }] },
      { type: "medusaGaze", rolls: [{ creatureId: 0, roll: 3, petrified: false }] },
      { type: "casualtyChosen", creatureId: 0, roll: 4, gotPreference: true },
      { type: "fightWon" },
      { type: "rubyTaken" },
      { type: "statueAroused" },
      { type: "strangerKilled", creatureId: 3 },
      { type: "pacified" },
      { type: "strangersJoined", count: 2 },
      { type: "fightStarted", surprise: 1 },
      { type: "trapAvoided" },
    ];
    expect(eventNotices(handled)).toHaveLength(0);
  });
});

describe("eventNotices — standing traps (trapRules)", () => {
  it("says why a party that lost its Dwarf fell as it tried to leave", () => {
    const n = eventNotices([{ type: "trapSprung", level: 2, guideLost: true }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/dwarf/i);
    expect(n[0]!.tone).toBe("bad");
  });

  it("tells the player a deliberate fall gives surprise over any strangers below — without claiming there are some", () => {
    const n = eventNotices([{ type: "trapSprung", level: 2, deliberate: true }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/any strangers/i);
    expect(n[0]!.text).toMatch(/surprise/i);
    expect(n[0]!.text).not.toMatch(/the strangers below/i);
    expect(n[0]!.tone).toBe("good");
  });

  it("announces a fall that follows a won fight (the Ghouls, then the Trap), which no move indicator narrates", () => {
    const n = eventNotices([{ type: "fightWon" }, { type: "trapSprung", level: 2 }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/floor gives way/i);
  });

  it("is silent for the pause itself (the popup is the prompt) and for an ordinary fall", () => {
    expect(eventNotices([{ type: "trapLooms" }])).toHaveLength(0);
    expect(eventNotices([{ type: "trapSprung", level: 2 }])).toHaveLength(0);
  });
});

describe("eventNotices", () => {
  it("produces no text notices for a Viper Pit crossing (its dice overlay shows the outcome)", () => {
    const events: GameEvent[] = [
      { type: "crossedSpecial", special: SPECIAL_VIPER_PIT },
      { type: "viperPit", rolls: [{ creatureId: 0, roll: 1, died: true }] },
      { type: "memberDied", creatureId: 0 }, // Hero — shown by the dice, not as a duplicate notice
    ];
    expect(eventNotices(events)).toEqual([]);
  });

  it("says nothing when fighters retake the treasure they set down: the button press is the confirmation", () => {
    expect(eventNotices([{ type: "droppedRetaken", count: 2 }])).toEqual([]);
  });

  it("reports Deep Pool treasure being dropped and reclaimed", () => {
    expect(eventNotices([{ type: "treasureDropped", count: 2 }])[0]!.text).toMatch(/2 heavy treasures sink/i);
    expect(eventNotices([{ type: "deepPoolDelay", loads: 2, turns: 1 }])[0]!.text).toMatch(/2 trips.*1 turn lost/i);
    expect(eventNotices([{ type: "treasureReclaimed", count: 1 }])[0]!).toMatchObject({ tone: "good" });
    expect(eventNotices([{ type: "crossedSpecial", special: SPECIAL_DEEP_POOL }])[0]!.text).toMatch(/deep pool/i);
  });

  it("describes hazards, but defers a Trap to its own UI (a Mutiny only speaks up when it changed nothing)", () => {
    expect(eventNotices([{ type: "hazardFired", hazard: HAZARD_MEDUSA }])[0]!.text).toMatch(/medusa/i);
    expect(eventNotices([{ type: "hazardFired", hazard: HAZARD_EARTHQUAKE }])[0]!.text).toMatch(/earthquake/i);
    expect(eventNotices([{ type: "hazardFired", hazard: HAZARD_MUTINY }]).map((n) => n.text).join()).toMatch(/no allies/i);
    expect(eventNotices([{ type: "hazardFired", hazard: HAZARD_TRAP }])).toHaveLength(0);
  });

  it("reports a mutiny with deserter and dropped-loot counts", () => {
    const n = eventNotices([{ type: "mutinied", deserters: [5, 6], treasures: [1] }]);
    expect(n[0]!.text).toMatch(/2 allys desert/i);
    expect(n[0]!.text).toMatch(/dropping 1 item/i);
    expect(n[0]!.tone).toBe("bad");
  });

  it("reports artifact / special-area effects", () => {
    expect(eventNotices([{ type: "secretDoorRevealed", dir: DIR_DOWN }])[0]!.text).toMatch(/below/i);
    expect(eventNotices([{ type: "secretDoorRevealed", dir: DIR_UP }])[0]!.text).toMatch(/above/i);
    expect(eventNotices([{ type: "dragonsLulled", count: 3 }])[0]!.text).toMatch(/3 dragons/i);
    expect(eventNotices([{ type: "annihilated", creatureId: 9 }])[0]!.text).toMatch(/eye of god/i);
    expect(eventNotices([{ type: "annihilated", creatureId: 9, floor: true }])[0]!.text).toMatch(/lies here/i);
    expect(eventNotices([{ type: "annihilated", creatureId: 15, floor: true, arrived: true }])[0]!.text).toMatch(/materialise/i);
    expect(eventNotices([{ type: "eyeIgnored", creatureId: 22 }])[0]!.text).toMatch(/Ghouls/);
    expect(eventNotices([{ type: "carpetUsed", dir: DIR_DOWN }])[0]!.text).toMatch(/magic carpet/i);
  });

  it("reports Balm/Staff via their generic artifactUsed, but not carpet/flute (which have their own events)", () => {
    expect(eventNotices([{ type: "artifactUsed", artifact: 6 }])[0]!.text).toMatch(/healing balm/i);
    expect(eventNotices([{ type: "artifactUsed", artifact: 9 }])[0]!.text).toMatch(/magic staff/i);
    // Carpet emits artifactUsed + carpetUsed; only the carpetUsed line should show (no double).
    expect(eventNotices([{ type: "artifactUsed", artifact: 4 }, { type: "carpetUsed", dir: DIR_DOWN }])).toHaveLength(1);
  });

  it("warns when a retreat hits a dead end and the party is forced back to fight", () => {
    const out = eventNotices([{ type: "deadEnd", dir: 1, retreat: true }]); // this test covers the RETREAT flavor
    expect(out).toHaveLength(1);
    expect(out[0]!.tone).toBe("bad");
    expect(out[0]!.text).toMatch(/dead end/i);
    expect(out[0]!.text).toMatch(/north/i);
    expect(out[0]!.text).toMatch(/fight another round/i);
  });

  it("stays silent for events that already have dedicated UI", () => {
    const handled: GameEvent[] = [
      { type: "reaction", outcome: "hostile", roll: 1 },
      { type: "combatRoll", party: "Hero", enemy: "Troll", partyRoll: 6, enemyRoll: 1, partyTotal: 11, enemyTotal: 5, result: "partyWon" },
      { type: "chestOpened", result: 6 },
      { type: "drewChamber", strangers: [], treasures: [], hazards: [] },
      { type: "trapSprung", level: 2 },
      { type: "moved", area: 1, level: 1 },
      { type: "gameOver", gs: 1 },
    ];
    expect(eventNotices(handled)).toHaveLength(0);
  });

  it("leaves the Sorcerer's fall (and the other celebrated feats) to the celebration overlay, not a text notice", () => {
    // feats.ts words these; a notice as well would say everything twice.
    expect(eventNotices([{ type: "sorcererSlain" }])).toEqual([]);
    expect(eventNotices([{ type: "dragonSlain", creatureId: 12, kills: 1 }])).toEqual([]);
  });

  it("announces the Whirlpool's entry telegraph distinctly from Deep Pool / Viper Pit", () => {
    expect(eventNotices([{ type: "enteredSpecial", special: SPECIAL_WHIRLPOOL }])[0]!.text).toMatch(/whirlpool/i);
  });

  it("bug fix 2026-08-08: the Chasm gets its own entry telegraph too, not the generic fallback", () => {
    expect(eventNotices([{ type: "enteredSpecial", special: SPECIAL_CHASM }])[0]!.text).toMatch(/chasm/i);
  });

  it("reports the Chasm descent (US-02); the Whirlpool crossing roll has its own dice overlay (US-05)", () => {
    expect(eventNotices([{ type: "chasmDescend" }])[0]!.text).toMatch(/climbs down into the chasm/i);
    // whirlpoolRoll moved to rollView's single-die overlay (Task 16) — no text notice here.
    expect(eventNotices([{ type: "whirlpoolRoll", roll: 1, dragged: true }])).toHaveLength(0);
    expect(eventNotices([{ type: "whirlpoolRoll", roll: 5, dragged: false }])).toHaveLength(0);
  });

  it("reports the Well's draw (US-07); the Bell Rope's three bands have their own dice overlay (US-03)", () => {
    expect(eventNotices([{ type: "wellDraw" }])[0]!.text).toMatch(/bucket rises/i);
    // bellRoll moved to rollView's single-die overlay (Task 16) — no text notice here.
    expect(eventNotices([{ type: "bellRoll", roll: 1, outcome: "vanish", creatureId: 0 }])).toHaveLength(0);
    expect(eventNotices([{ type: "bellRoll", roll: 2, outcome: "toll", creatureId: 0 }])).toHaveLength(0);
    expect(eventNotices([{ type: "bellRoll", roll: 5, outcome: "stir", creatureId: 0 }])).toHaveLength(0);
  });

  it("reports the Gallery's stone arrival, the Staff's group wake, and the Lair's stash landing (US-04/US-06)", () => {
    const stone = eventNotices([{ type: "galleryStone", creatureIds: [5] }])[0]!;
    expect(stone.text).toMatch(/strangers here are stone/i);

    // Waking is the player's choice now (issue #105): one statue, or several; the text never says "every" when some may stay stone.
    const group = eventNotices([{ type: "staffWake", creatureIds: [5, 5] }])[0]!;
    expect(group.text).toMatch(/magic staff blazes/i);
    expect(group.text).toMatch(/2 stone figures crack and stir/i);
    const single = eventNotices([{ type: "staffWake", creatureIds: [5] }])[0]!;
    expect(single.text).toMatch(/the stone man cracks and stirs/i);

    // The stone line is shown whenever the Gallery is entered (a Staff no longer wakes them on entry).
    expect(eventNotices([{ type: "galleryStone", creatureIds: [5] }]).map((n) => n.text)).toEqual(["The strangers here are stone — silent, waiting."]);

    // Using the Staff on a statue emits artifactUsed 9 AND staffWake: only the wake line is told, not "frees a companion from stone".
    const used = eventNotices([{ type: "artifactUsed", artifact: 9 }, { type: "staffWake", creatureIds: [5] }]);
    expect(used).toHaveLength(1);
    expect(used[0]!.text).toMatch(/blazes/i);
    expect(eventNotices([{ type: "artifactUsed", artifact: 9 }])[0]!.text).toMatch(/frees a companion from stone/i); // a party member: unchanged

    const stash = eventNotices([{ type: "lairStash", treasureIds: [1] }])[0]!;
    expect(stash.text).toMatch(/harpies' hoard glitters/i);
    expect(stash.tone).toBe("good");
  });

  it("a theft delivered to a Lair elsewhere says the artifacts lie in the lair, not that the hoard glitters 'here' (issue #45)", () => {
    const out = eventNotices([
      { type: "lairStash", treasureIds: [1] },
      { type: "harpiesSteal", treasureIds: [1], cursed: false },
    ]);
    expect(out.map((n) => n.text)).toEqual([
      expect.stringMatching(/Harpies swoop!.*wheel away toward their lair/),
      "The stolen artifacts now lie in the harpies' lair.",
    ]);
  });

  it("special-areas revision 2026-08-08: reports treasure fallen through from a Chasm/Whirlpool above", () => {
    const delivered = eventNotices([{ type: "pendingDropDelivered", treasureIds: [1] }])[0]!;
    expect(delivered.text).toMatch(/fallen through from above/i);
    expect(delivered.text).toMatch(/gold/i);
  });

  it("reports the Crypt's park notice verbatim; its two roll outcomes have their own dice overlay (US-08)", () => {
    const parked = eventNotices([{ type: "cryptParked" }])[0]!;
    expect(parked.text).toBe("A sealed crypt squats in the corner of this chamber.");

    // cryptRoll moved to rollView's single-die overlay (Task 16) — no text notice here.
    expect(eventNotices([{ type: "cryptRoll", roll: 1, outcome: "trap" }])).toHaveLength(0);
    expect(eventNotices([{ type: "cryptRoll", roll: 5, outcome: "find" }])).toHaveLength(0);
  });

  it("reports Desertion's Wolf-skip notice and derives the all-stay summary; per-ally rolls have their own dice lanes (US-09/US-18)", () => {
    // desertionRoll moved to rollView's per-ally dice lanes (Task 16) — no text notice per roll; a
    // deserting roll alone produces nothing (no "holds together" summary — someone left).
    expect(eventNotices([{ type: "desertionRoll", creatureId: 5, roll: 1, deserted: true, items: [1, 3] }])).toHaveLength(0);
    // A single non-deserting roll alone still triggers the derived "holds together" summary below —
    // that's the ONLY text this event type can still produce.
    // A roll that left everyone in place says nothing here: the dice overlay already reads "The party holds together.".
    expect(eventNotices([{ type: "desertionRoll", creatureId: 6, roll: 4, deserted: false, items: [1] }])).toHaveLength(0);

    const wolf = eventNotices([{ type: "wolfUnmoved", hazard: HAZARD_DESERTION }])[0]!;
    expect(wolf.text).toBe("The Wolf is unmoved.");

    // "The party holds together." is derived, not its own event: present whenever Desertion had at
    // least one ally to consider (a roll OR a Wolf skip) and none actually left; absent when the
    // batch is empty, or someone deserted.
    const allStay = eventNotices([
      { type: "desertionRoll", creatureId: 5, roll: 4, deserted: false, items: [] },
      { type: "desertionRoll", creatureId: 6, roll: 5, deserted: false, items: [] },
    ]);
    expect(allStay.some((n) => n.text === "The party holds together.")).toBe(false);

    // An all-Wolf-ally roster rolls nothing at all (every ally is skipped) but still holds together.
    const allWolves = eventNotices([
      { type: "wolfUnmoved", hazard: HAZARD_DESERTION },
      { type: "wolfUnmoved", hazard: HAZARD_DESERTION },
    ]);
    expect(allWolves.some((n) => n.text === "The party holds together.")).toBe(true);

    const oneDeserted = eventNotices([
      { type: "desertionRoll", creatureId: 5, roll: 1, deserted: true, items: [] },
      { type: "desertionRoll", creatureId: 6, roll: 5, deserted: false, items: [] },
    ]);
    expect(oneDeserted.some((n) => n.text === "The party holds together.")).toBe(false);

    expect(eventNotices([]).some((n) => n.text === "The party holds together.")).toBe(false);
  });

  it("does NOT let a Medusa- or Mutiny-sourced wolfUnmoved feed Desertion's 'holds together' summary (review fix, US-18)", () => {
    // A plain Medusa turn with an immune Wolf ally present must not spuriously read as Desertion's
    // "everyone stayed" outcome — nothing was ever at risk of deserting.
    const medusaWithWolf = eventNotices([{ type: "wolfUnmoved", hazard: HAZARD_MEDUSA }]);
    expect(medusaWithWolf.some((n) => n.text === "The party holds together.")).toBe(false);

    // A Mutiny batch where one Wolf ally is immune AND a different ally actually deserts must not
    // show a contradictory "holds together" line alongside the `mutinied` desertion notice.
    const mutinyMixed = eventNotices([
      { type: "wolfUnmoved", hazard: HAZARD_MUTINY },
      { type: "mutinied", deserters: [5], treasures: [1] },
    ]);
    expect(mutinyMixed.some((n) => n.text === "The party holds together.")).toBe(false);

    // A Mutiny batch with ONLY a Wolf immune (nobody else to desert) is likewise not Desertion
    // activity — it must not borrow Desertion's summary line either.
    const mutinyWolfOnly = eventNotices([{ type: "wolfUnmoved", hazard: HAZARD_MUTINY }]);
    expect(mutinyWolfOnly.some((n) => n.text === "The party holds together.")).toBe(false);

    // Desertion's OWN all-Wolf "holds together" behaviour (pinned above, T8) still holds.
    const desertionAllWolves = eventNotices([{ type: "wolfUnmoved", hazard: HAZARD_DESERTION }]);
    expect(desertionAllWolves.some((n) => n.text === "The party holds together.")).toBe(true);
  });

  it("reports Harpies' theft (with lair-known wording), its park lurk, and the Eye-of-God curse line (US-10)", () => {
    const stolenUnknownLair = eventNotices([{ type: "harpiesSteal", treasureIds: [3], cursed: false }]);
    expect(stolenUnknownLair[0]!.text).toMatch(/harpies swoop/i);
    expect(stolenUnknownLair[0]!.text).toMatch(/lair you have not yet found/i);
    expect(stolenUnknownLair).toHaveLength(1); // no curse line when nothing cursed

    // A companion lairStash in the SAME batch (chamber.ts's stashOrDeliver) means the Lair is
    // already on the map — the wording switches accordingly (design US-10 Feedback).
    const stolenKnownLair = eventNotices([
      { type: "harpiesSteal", treasureIds: [3], cursed: false },
      { type: "lairStash", treasureIds: [3] },
    ]);
    expect(stolenKnownLair[0]!.text).toMatch(/toward their lair/i);
    expect(stolenKnownLair[0]!.text).not.toMatch(/have not yet found/i);

    const cursed = eventNotices([{ type: "harpiesSteal", treasureIds: [13], cursed: true }]);
    expect(cursed.some((n) => n.text === "The Eye of God is torn away — its curse descends upon you.")).toBe(true);

    const lurk = eventNotices([{ type: "harpiesLurk" }]);
    expect(lurk[0]!.text).toBe("Harpies circle overhead, eyeing your baggage.");
  });

  it("says when a Unicorn that was set apart joins the party, and when it hangs back from a fight (GitHub #83)", () => {
    expect(eventNotices([{ type: "unicornJoins", count: 1 }])).toEqual([{ text: "The Unicorn joins your party!", tone: "good" }]);
    expect(eventNotices([{ type: "unicornHangsBack", count: 1 }]).map((n) => n.text)).toEqual(["The Unicorn hangs back from the fight. It will join you if you win."]);
  });

  it("reports Quarrel's too-few-combatants fizzle; the duel itself has its own dice overlay (US-11)", () => {
    // quarrel moved to rollView's side-by-side dice overlay (Task 16) — no text notice here.
    expect(eventNotices([{ type: "quarrel", aId: 0, bId: 5, aRoll: 2, bRoll: 5, loserId: 0 }])).toHaveLength(0);
    expect(eventNotices([{ type: "quarrel", aId: 0, bId: 5, aRoll: 4, bRoll: 4, loserId: null }])).toHaveLength(0);

    const fizzled = eventNotices([{ type: "quarrelFizzled" }]);
    expect(fizzled).toHaveLength(1);
    expect(fizzled[0]!.tone).toBe("neutral");
  });

  it("reports the Spell's remap and its fizzle verbatim (US-22)", () => {
    const remapped = eventNotices([{ type: "spellRemap", fizzled: false }]);
    expect(remapped[0]!.text).toBe("A spell takes hold — the tunnel behind you folds in on itself and is elsewhere. Its secret doors are gone.");

    const fizzled = eventNotices([{ type: "spellRemap", fizzled: true }]);
    expect(fizzled[0]!.text).toBe("A spell crackles through the cave… and finds nothing to grip.");
  });

  it("reports the Thief's silent lift by item name (US-17)", () => {
    const lifted = eventNotices([{ type: "thiefPalmed", tid: 1 }])[0]!;
    expect(lifted.text).toBe("The Thief palms the Gold.");
    expect(lifted.tone).toBe("good");
  });

  it("reports the Apprentice's Sorcerer-death revert and exit-cave desertion verbatim (US-14)", () => {
    const turned = eventNotices([{ type: "apprenticeTurned", count: 1, items: [] }])[0]!;
    expect(turned.text).toBe("The Apprentice's eyes go cold.");
    expect(turned.tone).toBe("bad");

    const staying = eventNotices([{ type: "apprenticeStaysBehind", count: 1 }])[0]!;
    expect(staying.text).toBe("The Apprentice melts back into the dark.");
  });

  it("reports the Demon's spawn/disperse/ambush notices verbatim (US-13)", () => {
    const spawned = eventNotices([{ type: "demonSpawned" }])[0]!;
    expect(spawned.text).toBe("Something vast and wrong now waits on your back-trail.");

    const dispersed = eventNotices([{ type: "demonDispersed" }])[0]!;
    expect(dispersed.text).toBe("The Demon claws at fallen rock, finds no purchase in the ruined dark, and disperses.");

    const unfolds = eventNotices([{ type: "demonUnfolds" }])[0]!;
    expect(unfolds.text).toBe("The Demon unfolds from the shadows.");

    const slew = eventNotices([{ type: "demonSlew", creatureId: 0 }])[0]!;
    expect(slew.text).toMatch(/Demon/);
    expect(slew.tone).toBe("bad");
  });

  it("stays silent for the Elixir's three outcome bands — its own single-die dice overlay covers them (US-19)", () => {
    // elixirDrunk moved to rollView's single-die overlay (Task 16) — no text notice here.
    expect(eventNotices([{ type: "elixirDrunk", creatureId: 0, roll: 1, outcome: "death" }])).toHaveLength(0);
    expect(eventNotices([{ type: "elixirDrunk", creatureId: 0, roll: 2, outcome: "nothing" }])).toHaveLength(0);
    expect(eventNotices([{ type: "elixirDrunk", creatureId: 0, roll: 6, outcome: "strength" }])).toHaveLength(0);
    // The ordinary death machinery (a companion event on the death band) is unaffected.
    expect(eventNotices([{ type: "itemsSpilled", creatureId: 0, items: [1] }])).toHaveLength(1);
  });

  it("reports Holy Water's four outcomes verbatim, by kit-inclusive creature name where relevant (US-20)", () => {
    const revived = eventNotices([{ type: "holyWaterRevived", creatureId: 5 }])[0]!;
    expect(revived.text).toBe("The stone sloughs away — Man breathes again.");
    expect(revived.tone).toBe("good");

    // Statue-wake and destroy/weaken can name a KIT creature id (14-20), past the base CREATURES
    // table's range — this is exactly what routing through ALL_CREATURES (not the base-only
    // `name()` helper) is for.
    const woke = eventNotices([{ type: "holyWaterStatueWoke", creatureId: 18 }])[0]!; // Witch
    expect(woke.text).toBe("The stone cracks — the Witch stirs!");

    const medusaGone = eventNotices([{ type: "holyWaterMedusaDestroyed" }])[0]!;
    expect(medusaGone.text).toBe("The water sears the Medusa into mist.");

    const demonGone = eventNotices([{ type: "holyWaterFoeDestroyed", creatureId: 15 }])[0]!; // Demon
    expect(demonGone.text).toBe("The water sears the Demon into mist.");

    const weakened = eventNotices([{ type: "holyWaterWeakened", creatureId: 14 }])[0]!; // Apprentice
    expect(weakened.text).toBe("The Apprentice recoils, diminished.");
  });

  it("reports the Scroll's destroy/survivor lines and the standing curse notice, handling empty lists (US-21)", () => {
    const both = eventNotices([{ type: "scrollRead", destroyed: [5], survivors: [9] }]);
    expect(both[0]!.text).toBe("The words burn the air. Man crumble to dust. The survivors — Spectre — laugh.");
    expect(both[1]!.text).toBe("A curse settles on the party.");
    expect(both[1]!.tone).toBe("bad");

    const noSurvivors = eventNotices([{ type: "scrollRead", destroyed: [5, 2], survivors: [] }]);
    expect(noSurvivors[0]!.text).toBe("The words burn the air. Man, Ogre crumble to dust.");

    const noDestroyed = eventNotices([{ type: "scrollRead", destroyed: [], survivors: [9] }]);
    expect(noDestroyed[0]!.text).toBe("The words burn the air. Nothing here is mundane enough to crumble. The survivors — Spectre — laugh.");
    expect(noDestroyed[0]!.tone).toBe("neutral");
  });

  it("reports the Magic Shield's ward notices verbatim, by mode (US-23)", () => {
    const nullified = eventNotices([{ type: "shieldWarded", creatureId: 3, mode: "nullify" }])[0]!; // Troll
    expect(nullified.text).toBe("The Magic Shield turns the Troll's power aside.");
    expect(nullified.tone).toBe("good");

    const weakened = eventNotices([{ type: "shieldWarded", creatureId: 11, mode: "weaken" }])[0]!; // Sorcerer
    expect(weakened.text).toBe("The Shield dims the Sorcerer's power (−2).");
    expect(weakened.tone).toBe("good");
  });

  // Bug fix 2026-08-09 (SC-EXT-40): the Shield's own forced-standoff clause vs a Spectre/Demon.
  it("reports the Magic Shield's forced standoff, naming every foe it held off", () => {
    const one = eventNotices([{ type: "shieldStalemate", creatureIds: [9] }])[0]!; // Spectre
    expect(one.text).toBe("The Magic Shield holds Spectre at bay — neither side can land a blow this round.");
    expect(one.tone).toBe("neutral");

    const both = eventNotices([{ type: "shieldStalemate", creatureIds: [9, 15] }])[0]!; // Spectre + Demon
    expect(both.text).toBe("The Magic Shield holds Spectre, Demon at bay — neither side can land a blow this round.");
  });

  it("reports the Magic Shield saving its bearer from a lost round", () => {
    expect(eventNotices([{ type: "shieldSaved", creatureId: 1 }])).toEqual([{ text: "The Magic Shield saves W-Hero — the blow fails!", tone: "good" }]);
  });

  it("reports the Demon's own kill line verbatim, but stays silent for an ordinary stranger (fix round, US-13)", () => {
    const demonKilled = eventNotices([{ type: "strangerKilled", creatureId: 15 }]);
    expect(demonKilled).toHaveLength(1);
    expect(demonKilled[0]!.text).toBe("The Demon collapses into ash.");

    // An ordinary foe (e.g. a Troll) stays folded into combatView's generic "N foe(s) down".
    expect(eventNotices([{ type: "strangerKilled", creatureId: 3 }])).toHaveLength(0);
  });

  it("names a kit ally by its real name, not 'a creature' (Task 16 carry-forward: name() -> ALL_CREATURES)", () => {
    // The Demon's own kill line can name a kit victim (e.g. a Witch ally).
    expect(eventNotices([{ type: "demonSlew", creatureId: 18 }])[0]!.text).toBe("The Demon's malice claims Witch!");
    // Every other base(name)-driven site is widened the same way — pinned via a representative site
    // (itemsSpilled) rather than re-testing all of them individually.
    expect(eventNotices([{ type: "itemsSpilled", creatureId: 19, items: [] }])[0]!.text).toBe("Thief's carried items spill onto the floor.");
    expect(eventNotices([{ type: "spectreSlew", creatureId: 16 }])[0]!.text).toBe("A Spectre's touch slays Lion!");
  });

  it("noticeTone prefers bad, then good, then neutral", () => {
    expect(noticeTone([{ text: "", tone: "neutral" }, { text: "", tone: "good" }, { text: "", tone: "bad" }])).toBe("bad");
    expect(noticeTone([{ text: "", tone: "neutral" }, { text: "", tone: "good" }])).toBe("good");
    expect(noticeTone([{ text: "", tone: "neutral" }])).toBe("neutral");
  });
});
describe("deadEnd flavors (retreat vs plain move)", () => {
  it("a fight retreat's dead end keeps the bounced-back-into-the-fight wording", () => {
    const out = eventNotices([{ type: "deadEnd", dir: 3, retreat: true } as GameEvent]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toBe("The way south is a dead end — the party can't escape and must fight another round.");
  });
  it("a plain exploration dead end is silent — no notice on every bumped wall", () => {
    const out = eventNotices([{ type: "deadEnd", dir: 3 } as GameEvent]);
    expect(out).toHaveLength(0);
  });
  // Dead End rule (§6.3.2, "forced redraw"): a notice here forces a React state update the instant
  // the mutation promise resolves, ahead of the separate Convex subscription push — racing the
  // client's own optimistic move animation and visibly bouncing the party out of the tile it already
  // (correctly) landed on and back in again (apps/view/engineAdapter.ts's `present`/`sync` staleness).
  // Silent, like a plain deadEnd: the canvas already shows the party's real landing tile, and the
  // mechanical detail is fully captured in the debug/game logs (gameLog.ts) for anyone who needs it.
  it("a dead-end card swap is silent — the canvas already shows the real landing tile", () => {
    const out = eventNotices([{ type: "deadEndCardSwapped", removed: 31, drawn: 175 } as GameEvent]);
    expect(out).toHaveLength(0);
  });

  it("tells the player when no viable exit remains, and that they may play on or quit", () => {
    const out = eventNotices([{ type: "deadEndNoViableExits" } as GameEvent]);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toMatch(/no viable exits/i);
  });
});


describe("Sibyl notices (SC-SIB-5/8)", () => {
  it("announces her joining, her indifference, and the look", () => {
    expect(eventNotices([{ type: "sibylJoins" }])).toEqual([
      { text: "The Sibyl takes your side. She will not leave the cave.", tone: "good" },
    ]);
    expect(eventNotices([{ type: "sibylDeclines" }])).toEqual([
      { text: "The Sibyl watches you with calm indifference, and stays where she is.", tone: "neutral" },
    ]);
    // The look is its own feedback (the fading card, SibylLook): no repeating toast on every look.
    expect(eventNotices([{ type: "sibylExamined" }])).toEqual([]);
  });
});

describe("Mutiny and Desertion with nobody to affect (Peter's 2026-11-04 items 5 and 6)", () => {
  it("a Mutiny that changed nothing says there were no allies to turn", () => {
    const n = eventNotices([{ type: "hazardFired", hazard: 0 }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/no allies in the party/i);
  });
  it("a Mutiny that made allies desert adds nothing to its own notice", () => {
    const n = eventNotices([{ type: "hazardFired", hazard: 0 }, { type: "mutinied", deserters: [5], treasures: [] }]);
    expect(n.map((x) => x.text).join(" ")).not.toMatch(/stand firm/i);
  });
  it("a Desertion with no allies to roll for says so, instead of staying silent", () => {
    const n = eventNotices([{ type: "hazardFired", hazard: 5 }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/no allies/i);
  });
  it("a Desertion that rolled adds no second pop-up: the dice overlay carries the summary", () => {
    const n = eventNotices([{ type: "hazardFired", hazard: 5 }, { type: "desertionRoll", creatureId: 5, roll: 4, deserted: false, items: [] }]);
    expect(n.map((x) => x.text)).toEqual([]);
  });
});

describe("the Flute at the Viper Pit: playing it and crossing are different moments", () => {
  it("playing it says the vipers are asleep and that an exit is still to be chosen, not that the party has crossed", () => {
    const n = eventNotices([{ type: "vipersAsleep" }]);
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/choose an exit/i);
    expect(n[0]!.text).not.toMatch(/crosses unharmed/i);
  });
  it("the crossing itself adds no message: the party just walks on", () => {
    expect(eventNotices([{ type: "vipersLulled" }])).toEqual([]);
  });
});

describe("eventNotices: the chest Spectre departing", () => {
  it("says it disappears into the dark, after a Magic Shield stalemate with no dice rolled", () => {
    const ns = eventNotices([{ type: "shieldStalemate", creatureIds: [9] }, { type: "spectreDeparts" }, { type: "fightWon" }]);
    expect(ns.map((x) => x.text)).toEqual([expect.stringMatching(/Magic Shield holds .*at bay/), "The Spectre disappears into the dark."]);
  });
});

describe("eventNotices: forsaking the Eye of God (issue #112)", () => {
  it("says a curse settles on the party when the Sorcerer is alive", () => {
    expect(eventNotices([{ type: "eyeForsaken" }])).toEqual([{ text: "The Eye of God leaves its bearer — a curse settles on the party (−1 to every roll).", tone: "bad" }]);
  });
  it("says the curse has no effect when the Sorcerer is dead, instead of claiming one", () => {
    const [n] = eventNotices([{ type: "eyeForsaken", inert: true }]);
    expect(n!.text).toMatch(/Sorcerer is dead, so the curse has no effect/);
    expect(n!.text).not.toMatch(/settles on the party/);
    expect(n!.tone).toBe("neutral");
  });
});
