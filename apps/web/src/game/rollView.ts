// ALL_CREATURES/ALL_TREASURES (not the base-only tables): the kit's dice-overlay events can name a
// kit ally/stranger (14-21) — a Bell Rope puller, a Quarrel combatant, a Desertion roll, an Elixir
// drinker. Byte-identical for ids 0-13.
import { ALL_CREATURES, ALL_TREASURES, HAZARD_DESERTION, HAZARD_QUARREL, type GameEvent } from "@sorcerers-cave/engine";
import type { Lane } from "./DiceRoll";
import { firedSpent } from "./hazardCard";

export type Tone = "good" | "bad" | "neutral";
/** `stakes`, when present, is what is riding on the roll: the overlay then opens with a "Roll the dice" button so the player
 *  throws the dice themself (the values are already decided; the click only reveals them). Without it the dice tumble at once. */
/** `next` is the overlay to show once this one is dismissed: one action can call for several rolls (issue #145). */
export type RollView = { title: string; lanes: Lane[]; message: string; tone: Tone; stakes?: string; hazard?: number; next?: RollView };

// The Bell Rope's 2-3 "toll" band uses the design's exact foreboding wording (US-03 Feedback).
const BELL_TOLL_TEXT = "A bell tolls once, far above — and is answered by silence. Something, somewhere, now knows you are here.";

/** Turn a reaction event (+ any join) into a single-die overlay. */
/** The Unicorn that was set apart from its group (GitHub #83): the dice overlay carries these, because a notice is not shown beside one. */
const UNICORN_JOINS = " The Unicorn joins your party!";
const UNICORN_HANGS_BACK = " The Unicorn hangs back from the fight.";
const UNICORN_STEPS_BACK = " Its Woman has fallen, so the Unicorn steps back, indifferent.";
const UNICORN_STAYS_INDIFFERENT = " Its Woman has fallen, and the Unicorn stays indifferent.";

function reactionView(reaction: Extract<GameEvent, { type: "reaction" }>, joined: number, pacified: boolean, guarded: boolean, unicorn: "joins" | "hangsBack" | null = null): RollView {
  const message =
    reaction.outcome === "friendly"
      ? joined > 0
        ? "Friendly — they join your party!"
        : guarded
          ? "Friendly — but it stays to guard the chamber."
          : "Friendly — they join your party!"
      : reaction.outcome === "indifferent"
        ? pacified
          ? "Indifferent again — they now ignore you for good. Go on your way."
          : "Indifferent — they pay you no heed. You may leave by any doorway, or test them again."
        : "Hostile — they're ready for a fight!";
  const withUnicorn = message + (unicorn === "joins" ? UNICORN_JOINS : unicorn === "hangsBack" ? UNICORN_HANGS_BACK : "");
  const tone: Tone =
    reaction.outcome === "friendly" ? "good" : reaction.outcome === "hostile" ? "bad" : "neutral";
  return { title: "Reaction roll", lanes: [{ enemy: { value: reaction.roll } }], message: withUnicorn, tone };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** How a side's total is made: its total effective strength, the die, then each bonus or penalty on the die (Peter's step 3). */
function sumText(strength: number | undefined, die: number, mods: { label: string; value: number }[] = []): string | undefined {
  if (strength === undefined) return undefined;
  if (strength <= 0) return "0: no die roll, no bonus";
  const name = (label: string) => label.replace(/^The /, "").replace(/^(Surprise|Curse|Scroll)/, (w) => w.toLowerCase());
  return [`${strength} + die ${die}`, ...mods.map((m) => `${m.value < 0 ? "−" : "+"} ${Math.abs(m.value)} ${name(m.label)}`)].join(" ");
}

/** Turn a fight round's combat rolls into a party-vs-enemy overlay with both dice side by side. */
function combatView(events: GameEvent[]): RollView | null {
  const rolls = events.filter((e): e is Extract<GameEvent, { type: "combatRoll" }> => e.type === "combatRoll");
  if (rolls.length === 0) return null;
  const lanes: Lane[] = rolls.map((r) => ({
    party: { name: r.party, value: r.partyRoll, total: r.partyTotal, sum: sumText(r.partyStrength, r.partyRoll, r.partyMods), unrolled: r.partyStrength !== undefined && r.partyStrength <= 0, outcome: r.result === "partyWon" ? "win" : r.result === "enemyWon" ? "lose" : "tie" },
    enemy: { name: r.enemy, value: r.enemyRoll, total: r.enemyTotal, sum: sumText(r.enemyStrength, r.enemyRoll, r.enemyMods), unrolled: r.enemyStrength !== undefined && r.enemyStrength <= 0, outcome: r.result === "enemyWon" ? "win" : r.result === "partyWon" ? "lose" : "tie" },
  }));

  const over = events.some((e) => e.type === "gameOver");
  const won = events.some((e) => e.type === "fightWon");
  const rubyTaken = events.some((e) => e.type === "rubyTaken");
  const statue = events.some((e) => e.type === "statueAroused"); // Lost-Ruby statue fight
  const killed = events.filter((e) => e.type === "strangerKilled").length;
  // Count party losses from the round's MATCH RESULTS, not just memberDied events: when a two-member
  // group loses a match the death is deferred to a casualty choice (no memberDied is emitted yet), so
  // counting events alone reported 0 even though a roll was lost. Each enemy-won match costs exactly
  // one member (immediate or pending); a Spectre may slay one outside the matches, and The Ring can
  // avert a death.
  const enemyWon = rolls.filter((r) => r.result === "enemyWon").length;
  const spectreSlew = events.filter((e) => e.type === "spectreSlew").length;
  const prevented = events.filter((e) => e.type === "deathPrevented").length;
  const lost = Math.max(0, enemyWon + spectreSlew - prevented);

  // The Lost Ruby is guarded by a strength-8 statue (§16) — give that fight its own copy.
  if (rubyTaken || statue) {
    // The win is just the outcome: the prize wording (the Ruby, its points) is the celebration's (feats.ts).
    const message = rubyTaken
      ? "The guardian statue is overcome!"
      : over
        ? "The statue strikes — the party is slain…"
        : "The statue strikes your champion down!";
    return { title: "The guardian statue", lanes, message, tone: rubyTaken ? "good" : "bad" };
  }

  // The Ghouls fight one round and withdraw: there is no "victory" — count who fell and who fought them off.
  if (rolls.every((r) => /^Ghoul/.test(r.enemy))) {
    const wonDuels = rolls.filter((r) => r.result === "partyWon").length;
    const held = rolls.filter((r) => r.result === "tie").length;
    const tally = [
      `${lost === 0 ? "no members" : plural(lost, "member")} of the party fell`,
      `${wonDuels} fought off ${wonDuels === 1 ? "a Ghoul" : "their Ghouls"}`,
      ...(held ? [`${held} held ${held === 1 ? "its" : "their"} ground`] : []),
    ].join(", ");
    return { title: "The Ghouls", lanes, message: over ? `The Ghouls slay the party… (${tally})` : `${tally}.`, tone: lost > 0 ? "bad" : "good" };
  }

  // The last Woman fell and the Unicorn, left alone, turned indifferent and left: say so, or the wipe-out looks unexplained.
  const unicornLeft = events.some((e) => e.type === "unicornDeparted" && e.last);
  const message = over
    ? unicornLeft
      ? "The party is slain… With no Woman left, the Unicorn turned indifferent and left, and no one is left in the party."
      : "The party is slain…"
    : won
      ? "Victory — the foes have fallen!" + (events.some((e) => e.type === "unicornJoins") ? UNICORN_JOINS : "")
      : `Round resolved — ${killed} foe(s) down, ${lost} of yours lost.`;
  // One Unicorn message per round: a won fight in which it joins says only that (the step-back is just how it got there); a won fight with no
  // Woman left in the party says it stays indifferent; mid-fight it steps back.
  const stepped = !over && events.some((e) => e.type === "unicornStepsBack");
  const joins = events.some((e) => e.type === "unicornJoins");
  const stepsBack = !stepped || joins ? "" : won ? UNICORN_STAYS_INDIFFERENT : UNICORN_STEPS_BACK;
  const tone: Tone = over || lost > 0 ? "bad" : killed > 0 ? "good" : "neutral";
  // The chest's Spectre attacks for one round and then goes: say so, or a fended-off round ends without a word.
  const spectreGone = !over && events.some((e) => e.type === "spectreDeparts") ? " The Spectre disappears into the dark." : "";
  return { title: "Combat round", lanes, message: message + spectreGone + stepsBack, tone };
}

/** What the chest's Spectre did. Its round can already be over when the player sees this (a revised fight's one round is played at once),
 *  and the overlay then hides the notices, so it says everything: who it slew, that it vanished, any new leader. */
function spectreFromChest(events: GameEvent[]): { message: string; tone: Tone } {
  const name = (id: number) => ALL_CREATURES[id]?.name ?? "A companion";
  const eye = events.find((e) => e.type === "annihilated");
  if (eye) return { message: "A Spectre bursts from the chest — but the Eye of God destroys it on sight.", tone: "good" };
  const talisman = events.find((e) => e.type === "wardedOff");
  if (talisman) return { message: "A Spectre bursts from the chest — but the Talisman drives it off.", tone: "good" };
  const parts = ["A Spectre bursts from the chest and attacks!"];
  // However the party fends it off for the round (a Magic Shield stalemate, a caster or Sword-bearer holding or beating it, the Ring), say so.
  if (events.some((e) => e.type === "shieldStalemate")) parts.push("The Magic Shield holds it at bay — neither side can land a blow.");
  for (const r of events.filter((e): e is Extract<GameEvent, { type: "combatRoll" }> => e.type === "combatRoll" && e.enemy === "Spectre")) {
    if (r.result === "partyWon") parts.push(`${r.party} overcomes it.`);
    else if (r.result === "tie") parts.push(`${r.party} holds it off.`);
  }
  const slain = events.filter((e): e is Extract<GameEvent, { type: "spectreSlew" } | { type: "memberDied" }> => e.type === "spectreSlew" || e.type === "memberDied");
  for (const s of slain) parts.push(s.type === "spectreSlew" ? `Its touch slays ${name(s.creatureId)}.` : `${name(s.creatureId)} falls.`);
  for (const d of events.filter((e): e is Extract<GameEvent, { type: "deathPrevented" }> => e.type === "deathPrevented")) parts.push(`The Ring saves ${name(d.creatureId)}.`);
  const over = events.some((e) => e.type === "gameOver");
  const destroyed = events.some((e) => e.type === "strangerKilled" && e.creatureId === 9);
  const departed = events.some((e) => e.type === "spectreDeparts");
  if (over) parts.push("The party is wiped out…");
  else if (destroyed) parts.push("The Spectre is destroyed.");
  else if (departed) parts.push("The Spectre disappears into the dark.");
  else if (events.some((e) => e.type === "fightStarted")) parts.push("Defend yourselves!");
  const leader = events.find((e): e is Extract<GameEvent, { type: "leaderChosen" }> => e.type === "leaderChosen");
  if (leader) parts.push(`${name(leader.creatureId)} is now the party's leader.`);
  const fended = destroyed || departed || events.some((e) => e.type === "shieldStalemate");
  return { message: parts.join(" "), tone: slain.length > 0 || over ? "bad" : fended ? "good" : "neutral" };
}

/** Turn an opened Treasure Chest (a d6) into a single-die overlay — otherwise its
 *  curse / Spectre / loot outcome is invisible. */
function chestView(events: GameEvent[]): RollView | null {
  const chest = events.find((e): e is Extract<GameEvent, { type: "chestOpened" }> => e.type === "chestOpened");
  if (!chest) return null;
  const OUTCOME: Record<number, { message: string; tone: Tone }> = {
    1: { message: "A curse! A curse card settles on the party — −1 to every roll, and −30 points at scoring.", tone: "bad" },
    2: spectreFromChest(events),
    3: { message: "Only sand — nothing of value.", tone: "neutral" },
    4: { message: "Silver! Four bags (20 points) spill onto the floor, ready to pick up.", tone: "good" },
    5: { message: "Gold! Four bags (40 points) spill onto the floor, ready to pick up.", tone: "good" },
    6: { message: "Gems! Four bags (80 points) spill onto the floor, ready to pick up.", tone: "good" },
  };
  const o = OUTCOME[chest.result] ?? { message: "The chest creaks open.", tone: "neutral" as Tone };
  return { title: "The Treasure Chest", lanes: [{ enemy: { value: chest.result } }], message: o.message, tone: o.tone, stakes: "You lift the lid. A 1 is a curse, a 2 a Spectre, a 3 only sand — but a 4, 5 or 6 is silver, gold or gems." };
}

/** Turn a decided casualty (a 2-member match loss) into a single-die overlay showing the d6 and
 *  whether the player's preference was honoured. */
function casualtyView(events: GameEvent[]): RollView | null {
  const c = events.find((e): e is Extract<GameEvent, { type: "casualtyChosen" }> => e.type === "casualtyChosen");
  if (!c) return null;
  const who = ALL_CREATURES[c.creatureId]?.name ?? "A companion";
  return {
    title: "Who falls",
    lanes: [{ enemy: { value: c.roll } }],
    message: `${who} falls — ${c.gotPreference ? "as you chose." : "fate decided otherwise."}`,
    tone: "bad",
  };
}

/** Turn Medusa's gaze into a die-per-member overlay (a 1-2 turns that creature to stone). */
function medusaView(events: GameEvent[]): RollView | null {
  const gaze = events.find((e): e is Extract<GameEvent, { type: "medusaGaze" }> => e.type === "medusaGaze");
  if (!gaze) return null;
  const lanes: Lane[] = gaze.rolls.map((r) => ({
    enemy: { name: ALL_CREATURES[r.creatureId]?.name ?? "?", value: r.roll, outcome: r.petrified ? "lose" : "win" },
  }));
  const stoned = gaze.rolls.filter((r) => r.petrified).length;
  const wipedOut = events.some((e) => e.type === "petrifiedOut");
  const message = wipedOut
    ? "Medusa's gaze petrifies the whole party…"
    : stoned > 0 ? `Medusa's gaze — ${stoned} turned to stone.` : "Medusa's gaze — the party averts its eyes!";
  return { title: "Medusa's gaze", lanes, message, tone: stoned > 0 ? "bad" : "good", stakes: "Every member of the party meets her gaze. A roll of 1 or 2 turns that creature to stone." };
}

/** Turn the Viper Pit crossing into a die-per-member overlay (a roll of 1 is a fatal fall). */
function viperView(events: GameEvent[]): RollView | null {
  const pit = events.find((e): e is Extract<GameEvent, { type: "viperPit" }> => e.type === "viperPit");
  if (!pit) return null;
  const lanes: Lane[] = pit.rolls.map((r) => ({
    enemy: { name: ALL_CREATURES[r.creatureId]?.name ?? "?", value: r.roll, outcome: r.died ? "lose" : "win" },
  }));
  const lost = pit.rolls.filter((r) => r.died).length;
  const wipedOut = events.some((e) => e.type === "gameOver");
  const message = wipedOut
    ? "The vipers take the last of the party…"
    : lost > 0 ? `The vipers strike — ${lost} fall into the pit.` : "The party picks its way across — all safe.";
  return { title: "The Viper Pit", lanes, message, tone: lost > 0 ? "bad" : "good", stakes: "Each creature edges across the ledge. A roll of 1 or 2 and it falls into the pit, lost with whatever it carried." };
}

/** Turn the Whirlpool's crossing roll into a single-die overlay (design US-05 Feedback, verbatim). */
function whirlpoolView(events: GameEvent[]): RollView | null {
  const w = events.find((e): e is Extract<GameEvent, { type: "whirlpoolRoll" }> => e.type === "whirlpoolRoll");
  if (!w) return null;
  const message = w.dragged ? "The whirlpool drags the whole party under!" : "The party wades the shallows safely.";
  return { title: "The Whirlpool", lanes: [{ enemy: { value: w.roll } }], message, tone: w.dragged ? "bad" : "good", stakes: "The party wades the shallows together. On a 1 or 2 the whirlpool drags the whole party down a level." };
}

/** Turn the Bell Rope's roll into a single-die overlay, one message per band (design US-03 Feedback, verbatim). */
function bellRopeView(events: GameEvent[]): RollView | null {
  const b = events.find((e): e is Extract<GameEvent, { type: "bellRoll" }> => e.type === "bellRoll");
  if (!b) return null;
  const puller = ALL_CREATURES[b.creatureId]?.name ?? "A companion";
  const message =
    b.outcome === "vanish" ? `The rope yanks ${puller} upward. They are never seen again.`
      : b.outcome === "toll" ? BELL_TOLL_TEXT
        : "The bell's echo shakes something loose — two cards are drawn. The party cannot withdraw this turn.";
  return { title: "The Bell Rope", lanes: [{ enemy: { value: b.roll } }], message, tone: b.outcome === "vanish" ? "bad" : "neutral", stakes: `${puller} takes hold of the rope. A 1 and they vanish for good; 2–3 the bell only rings; 4–6 two more cards are drawn.` };
}

/** Turn the Crypt's roll into a single-die overlay (design US-08 Feedback, verbatim). */
function cryptView(events: GameEvent[]): RollView | null {
  const c = events.find((e): e is Extract<GameEvent, { type: "cryptRoll" }> => e.type === "cryptRoll");
  if (!c) return null;
  const message = c.outcome === "trap" ? "The floor gives way! The party plunges into darkness." : "Within the crypt: gems!";
  return { title: "The Crypt", lanes: [{ enemy: { value: c.roll } }], message, tone: c.outcome === "trap" ? "bad" : "good", stakes: "The party steps inside the crypt. Low and the floor gives way beneath them; high and there are gems to be found." };
}

/** Turn Desertion's per-ally rolls into a die-per-ally overlay (design US-09 Feedback) — one lane per
 *  ally actually rolled (Wolves are skipped by the hazard itself, so they never appear here). */
function desertionView(events: GameEvent[]): RollView | null {
  const rolls = events.filter((e): e is Extract<GameEvent, { type: "desertionRoll" }> => e.type === "desertionRoll");
  if (rolls.length === 0) return null;
  const nameOf = (cid: number) => ALL_CREATURES[cid]?.name ?? "A companion";
  const itemsOf = (ids: number[]) => (ids.length ? ids.map((id) => ALL_TREASURES[id]?.name ?? "an item").join(", ") : "nothing");
  const lanes: Lane[] = rolls.map((r) => ({
    enemy: { name: nameOf(r.creatureId), value: r.roll, outcome: r.deserted ? "lose" : "win" },
  }));
  const deserters = rolls.filter((r) => r.deserted);
  const message = deserters.length
    ? deserters.map((r) => `${nameOf(r.creatureId)} slips away into the dark, taking ${itemsOf(r.items)}.`).join(" ")
    : "The party holds together.";
  return { title: "Desertion", lanes, message, tone: deserters.length ? "bad" : "good", stakes: "Each ally decides whether to stay. A roll of 1 or 2 and they slip away, taking everything they carry." };
}

/** Turn Quarrel's one-round mini-fight into a side-by-side dice overlay (design US-11 Feedback,
 *  verbatim) — the two forced combatants' d6s shown against each other, like a combat lane. */
function quarrelView(events: GameEvent[]): RollView | null {
  const q = events.find((e): e is Extract<GameEvent, { type: "quarrel" }> => e.type === "quarrel");
  if (!q) return null;
  const aName = ALL_CREATURES[q.aId]?.name ?? "?";
  const bName = ALL_CREATURES[q.bId]?.name ?? "?";
  const aOutcome = q.loserId === null ? "tie" : q.loserId === q.aId ? "lose" : "win";
  const bOutcome = q.loserId === null ? "tie" : q.loserId === q.bId ? "lose" : "win";
  const lanes: Lane[] = [{
    enemy: { name: aName, value: q.aRoll, total: q.aTotal, outcome: aOutcome },
    party: { name: bName, value: q.bRoll, total: q.bTotal, outcome: bOutcome },
  }];
  const verdict = q.loserId === null
    ? "They are pulled apart, fuming but unhurt."
    : `${ALL_CREATURES[q.loserId]?.name ?? "?"} falls to ${ALL_CREATURES[q.loserId === q.aId ? q.bId : q.aId]?.name ?? "?"}'s fury.`;
  // What each side fought on, so the Magic Shield's and the Eye's effect can be checked (GitHub #91/#92); events recorded before that carry no strengths.
  const warded = (id: number) => q.warded?.includes(id) ? " — magic nullified by the Magic Shield" : "";
  const strengths = q.aFs !== undefined && q.bFs !== undefined
    ? ` Strength: ${aName} ${q.aFs}${warded(q.aId)}, ${bName} ${q.bFs}${warded(q.bId)}.` : "";
  const outcome = verdict + strengths;
  return {
    title: "Quarrel",
    lanes,
    message: outcome,
    tone: q.loserId === null ? "good" : "bad",
    stakes: `Tempers flare between ${aName} and ${bName}, the two strongest of the party. Each rolls a die; the lower total falls.`,
  };
}

/** Turn the Elixir's draught into a single-die overlay, one message per band (design US-19 Feedback,
 *  verbatim). The ordinary death machinery's own notices (deathPrevented/eyeForsaken/itemsSpilled) on
 *  the death band still surface separately via `eventNotices` — only this event's own line lives here. */
function elixirView(events: GameEvent[]): RollView | null {
  const d = events.find((e): e is Extract<GameEvent, { type: "elixirDrunk" }> => e.type === "elixirDrunk");
  if (!d) return null;
  const drinker = ALL_CREATURES[d.creatureId]?.name ?? "A companion";
  const message =
    d.outcome === "death" ? `${drinker} convulses — poison!`
      : d.outcome === "nothing" ? "It tastes of pond water. Nothing happens."
        : "The draught takes hold."; // the prize wording ("…power settle into their bones", +2) is the celebration's (feats.ts)
  const tone: Tone = d.outcome === "death" ? "bad" : d.outcome === "nothing" ? "neutral" : "good";
  return { title: "The Elixir", lanes: [{ enemy: { value: d.roll } }], message, tone, stakes: `${drinker} raises the flask and drinks. Poison, pond water, or a surge of strength — only the dice know.` };
}

const OWN_HAZARD: Record<string, number | undefined> = { Desertion: HAZARD_DESERTION, Quarrel: HAZARD_QUARREL };

/** Build the dice overlays (if any) for the events an action produced: the first one, chained through `next` to any others. */
export function rollFromEvents(events: GameEvent[]): RollView | null {
  return rollViews(events).reduceRight<RollView | null>((next, view) => {
    // Only the Desertion and Quarrel rolls are about a hazard card, and each shows its own: not one that merely fired in the same action,
    // like the Harpies in the chamber with a Desertion, or a Quarrel on the Bell Rope's extra cards (issue #133).
    const own = OWN_HAZARD[view.title];
    const tagged = own !== undefined && firedSpent(events, own) ? { ...view, hazard: own } : view;
    return next ? { ...tagged, next } : tagged;
  }, null);
}

/** The Bell Rope's popup takes the dice, so the rolls of a Desertion or Quarrel among the two cards it draws would never be seen: the same
 *  wording, as text for the notices that follow the dice (issue #133). Empty when no Bell Rope was pulled. */
export function bellRopeExtraNotices(events: GameEvent[]): { text: string; tone: Tone; hazard?: number }[] {
  if (!events.some((e) => e.type === "bellRoll")) return [];
  return [desertionView(events), quarrelView(events)].flatMap((v) => {
    if (!v) return [];
    const hazard = OWN_HAZARD[v.title];
    return [{ text: `${v.title}: ${v.message}`, tone: v.tone, ...(hazard !== undefined && firedSpent(events, hazard) ? { hazard } : {}) }];
  });
}

/** The overlays for one action's events, in the order the engine played them. */
function rollViews(events: GameEvent[]): RollView[] {
  const reaction = events.find((e): e is Extract<GameEvent, { type: "reaction" }> => e.type === "reaction");
  if (reaction) {
    // `certain` (bug fix 2026-08-02): the leader's hostileMax/indiffMax make `outcome` the same
    // regardless of the roll (currently only the Unicorn) — nothing worth animating a die for.
    // eventNotices.ts covers this with plain text instead, so no dice overlay at all here.
    if (reaction.certain) return [];
    const joined = events.find((e): e is Extract<GameEvent, { type: "strangersJoined" }> => e.type === "strangersJoined")?.count ?? 0;
    const pacified = events.some((e) => e.type === "pacified");
    const guarded = events.some((e) => e.type === "unicornGuards");
    const unicorn = events.some((e) => e.type === "unicornJoins") ? "joins" : events.some((e) => e.type === "unicornHangsBack") ? "hangsBack" : null;
    return [reactionView(reaction, joined, pacified, guarded, unicorn)];
  }
  // These three tell the whole action themselves: the chest and the casualty take in any combat rolls, and the Bell Rope's extra cards
  // are told by its notices (bellRopeExtraNotices).
  const whole = chestView(events) ?? casualtyView(events) ?? bellRopeView(events);
  if (whole) return [whole];
  // Everything else is shown, one overlay after another: a roll must never push another out of sight (issue #145).
  const rolled: [GameEvent["type"], (events: GameEvent[]) => RollView | null][] = [
    ["medusaGaze", medusaView], ["viperPit", viperView], ["whirlpoolRoll", whirlpoolView], ["cryptRoll", cryptView],
    ["desertionRoll", desertionView], ["quarrel", quarrelView], ["elixirDrunk", elixirView], ["combatRoll", combatView],
  ];
  const at = (type: GameEvent["type"]) => events.findIndex((e) => e.type === type);
  return rolled.filter(([type]) => at(type) >= 0).sort(([a], [b]) => at(a) - at(b)).flatMap(([, view]) => view(events) ?? []);
}
