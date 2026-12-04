import {
  ALL_CREATURES, ALL_TREASURES,
  HAZARD_EARTHQUAKE, HAZARD_MEDUSA, HAZARD_GHOULS, HAZARD_MUTINY, HAZARD_TRAP, HAZARD_DESERTION,
  HAZARD_HARPIES, HAZARD_QUARREL, HAZARD_SPELL,
  SPECIAL_DEEP_POOL, SPECIAL_VIPER_PIT, SPECIAL_WHIRLPOOL, SPECIAL_CHASM,
  DIR_DOWN,
  type GameEvent,
} from "@sorcerers-cave/engine";
import { firedSpent, ownerOf } from "./hazardCard";
import { bellRopeExtraNotices } from "./rollView";

// Exhaustiveness guard for the switch in eventNotices(): if a new GameEvent member is added
// without a case below, TypeScript reports `x` as not assignable to `never` here — a compile
// error, not a silently-dropped event (docs/requirements/extension-kit/2026-07-26-engine-integration-design.md §1.5).
const assertNever = (x: never): void => {};

export type Tone = "good" | "bad" | "neutral";
export interface Notice {
  text: string;
  tone: Tone;
  /** A spent hazard card these notices tell of (Mutiny, Desertion, Quarrel, Spell, Harpies): the pop-up shows it, then it is discarded. */
  hazard?: number;
}

// ALL_CREATURES (not the base-only CREATURES, carry-forward from Task 15): any creatureId here can
// be a kit id (14-20) — a kit ally naming itself in bellRoll/quarrel/demonSlew/elixirDrunk/etc., or a
// kit stranger/statue in Holy Water's/Scroll's notices. Byte-identical for ids 0-13.
const name = (cid: number): string => ALL_CREATURES[cid]?.name ?? "a creature";
const allName = name; // former base/kit split retired — every site now goes through the same widened lookup
const treasureName = (tid: number): string => ALL_TREASURES[tid]?.name ?? "an item";
const itemList = (ids: number[]): string => ids.map(treasureName).join(", ");
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? "" : "s"}`;
const DIR_WORD: Record<number, string> = { 1: "north", 2: "east", 3: "south", 4: "west", 5: "up the stair", 6: "down the stair" };
// US-04 Feedback, verbatim — said where the party stands IN the Lair (the `lairStash` case). A theft delivered to a Lair elsewhere on the
// map reads LAIR_DELIVERED_TEXT instead: "here" and "among the bones" would put the party in the Lair (issue #45).
const LAIR_STASH_TEXT: Notice = { text: "The harpies' hoard glitters among the bones — the stolen artifacts are here.", tone: "good" };
const LAIR_DELIVERED_TEXT: Notice = { text: "The stolen artifacts now lie in the harpies' lair.", tone: "neutral" };

/** A short notice for a fired hazard's effect. Mutiny and Trap are surfaced elsewhere
 *  (the `mutinied` event and the trap confirm modal), so they produce nothing here. */
function hazardNotice(hz: number): Notice | null {
  switch (hz) {
    case HAZARD_EARTHQUAKE: return { text: "An earthquake! The area behind you collapses.", tone: "bad" };
    case HAZARD_MEDUSA: return { text: "Medusa's gaze sweeps the party — the unlucky are turned to stone.", tone: "bad" };
    case HAZARD_GHOULS: return null; // announced by the fight surface (revised combat) or shown as the per-member dice (legacy)
    case HAZARD_MUTINY: return null; // see the `mutinied` event
    case HAZARD_TRAP: return null;   // see trapSprung / trapAvoided (confirm modal)
    case HAZARD_DESERTION: return null; // see the per-ally `desertionRoll` / `wolfUnmoved` events
    case HAZARD_HARPIES: return null; // see `harpiesSteal` / `harpiesLurk`
    case HAZARD_QUARREL: return null; // see the `quarrel` event
    case HAZARD_SPELL: return null; // see `spellRemap` (covers both the remap and the fizzle)
    default: return { text: "A hazard strikes!", tone: "bad" };
  }
}

/**
 * Human-readable notices for events that otherwise produce no feedback (gap analysis #4):
 * special-area crossings and their casualties, hazards, Deep-Pool treasure, mutiny, and the
 * artifact / special-area effect outcomes. Events that already have dedicated UI — reaction &
 * combat rolls, chamber draws, the trap modal, the chest overlay, game-over — are intentionally
 * skipped so nothing is double-reported.
 */
export function eventNotices(events: GameEvent[]): Notice[] {
  return eventNoticesUntagged(events);
}

/** True when a dice popup does not tell the whole story, so the notices follow it once it is dismissed: a fall into the Trap after a fight
 *  (it has no indicator of its own), and the extra cards the Bell Rope draws (a Demon, a Crypt, an Earthquake, ... each with its own
 *  message, issue #133). Otherwise the dice already summarise the outcome and notices would repeat it. */
export const noticesAfterRoll = (events: readonly GameEvent[]): boolean => events.some((e) => e.type === "trapSprung" || e.type === "bellRoll");

/** The notices for a move made on the cave canvas. A move the engine refuses (`blocked`: no exit that way, or an exit already found to be a
 *  dead end) is told by the canvas's own prompt line, so it opens no "Aftermath" dialog; every other event reads as usual (issue #134). */
export function moveNotices(events: GameEvent[]): Notice[] {
  return eventNotices(events.filter((e) => e.type !== "blocked"));
}

function eventNoticesUntagged(events: GameEvent[]): Notice[] {
  // The Viper Pit crossing has its own die-per-member overlay (see rollView), which shows the crossing
  // and any fatal falls — so suppress the duplicate text notices for it.
  const hasViper = events.some((e) => e.type === "viperPit");
  const out: Notice[] = [];
  for (const e of events) {
    const start = out.length;
    switch (e.type) {
      case "blocked":
        // Generic no-op guard (wrong phase, invalid target, …) fired by many actions across both
        // single-player and multiplayer dispatch — previously silent everywhere it wasn't
        // preempted client-side, so give it a plain fallback notice.
        out.push({ text: "Nothing happens.", tone: "neutral" });
        break;
      case "planRejected":
        // The client pre-validates battle plans (FightSurface), but the engine is authoritative —
        // a plan it rejects reached the player as nothing but a log line until now.
        out.push({ text: `The battle plan is rejected: ${e.reason}`, tone: "bad" });
        break;
      case "enteredSpecial":
        // Special-areas revision (2026-08-08): the Chasm now gets its own telegraph too, matching
        // its three siblings — it previously fell through to the generic fallback text below.
        out.push({
          text: e.special === SPECIAL_VIPER_PIT
            ? "The party reaches the edge of the Viper Pit."
            : e.special === SPECIAL_DEEP_POOL
              ? "The party reaches the edge of the Deep Pool."
              : e.special === SPECIAL_WHIRLPOOL
                ? "Dark water churns here — crossing the shallows risks the pull of the whirlpool."
                : e.special === SPECIAL_CHASM
                  ? "The floor drops away into a yawning chasm here."
                  : "The party reaches a special area.",
          tone: "neutral",
        });
        break;
      case "itemsSpilled":
        out.push({ text: `${name(e.creatureId)}'s carried items spill onto the floor.`, tone: "neutral" });
        break;
      case "reaction": {
        // `certain` (bug fix 2026-08-02): set only when the leader's hostileMax/indiffMax make
        // `outcome` the same regardless of the roll — currently only the Unicorn (always
        // friendly), so this only ever needs the join/guard split, mirroring rollView.ts's
        // reactionView exactly. A non-certain reaction stays silent — rollView.ts's own single-die
        // overlay already covers it (see the silent group below).
        if (!e.certain) break;
        // A womanless Unicorn is indifferent (Peter's feedback #13): it cannot join and keeps guarding the treasure.
        if (e.outcome === "indifferent") {
          out.push({
            text: events.some((ev) => ev.type === "pacified")
              ? "Indifferent again — the Unicorn now ignores you for good and continues to guard the treasure."
              : "Indifferent — the Unicorn continues to guard the treasure. You may leave by any doorway, or test it again.",
            tone: "neutral",
          });
          break;
        }
        const joined = events.find((ev) => ev.type === "strangersJoined")?.count ?? 0;
        const guarded = events.some((ev) => ev.type === "unicornGuards");
        out.push({
          text: joined > 0
            ? "Friendly — they join your party!"
            : guarded
              ? "Friendly — but it stays to guard the chamber."
              : "Friendly — they join your party!",
          tone: "good",
        });
        break;
      }
      // Dice-overlay events (rollView.ts / FightSurface.tsx) already narrate their own outcome —
      // a text notice here would duplicate that dedicated UI, so these are handled-silence.
      case "moved": // reflected directly by the area/map display; nothing to narrate
      case "drewChamber": // the chamber-draw display (engineAdapter's `ev.chamber`)
      case "gameOver": // GameOverScreen / rollView's `over`/`wipedOut` messaging
      case "pacified": // folded into reactionView's "Indifferent again…" message
      case "strangersJoined": // folded into reactionView's "…they join your party!" message
      case "fightStarted": // FightSurface's surprise banner reads state.fight.surprise directly
      case "combatRoll": // rollView.combatView's party-vs-enemy dice overlay
      case "fightWon": // folded into combatView's "Victory" message
      case "casualtyChosen": // rollView.casualtyView's single-die overlay
      case "chestOpened": // rollView.chestView's single-die overlay
      case "rubyTaken": // folded into combatView's "guardian statue" overlay message
      case "statueAroused": // folded into combatView's "guardian statue" overlay message
      case "medusaGaze": // rollView.medusaView's die-per-member overlay
      case "viperPit": // rollView.viperView's die-per-member overlay (see `hasViper` above)
      case "trapAvoided": // the move-result trap indicator / confirm modal
      case "trapLooms": // `trapRules`: the TrapChoice popup is the prompt
      // Test Mode (§Test Mode): the TestControlsPanel already shows the armed override directly —
      // nothing to narrate here.
      case "testAreaQueued":
      case "testChamberQueued":
      case "testBellCardsQueued":
      case "testReactionQueued":
      case "testDieQueued":
      case "testAllDiceQueued":
      case "testDiceQueued":
      case "testOverridesCleared":
      case "testPackEmptied": // the cave's sealing tremor and panel say it
        break;
      case "strangerEquipped":
        out.push({ text: `The ${name(e.creatureId)} snatches up the ${treasureName(e.artifact)}!`, tone: "bad" });
        break;
      case "strangerVanished":
        out.push({ text: `The ${name(e.creatureId)} vanishes with ${treasureName(e.artifact)}, leaving the rest behind.`, tone: "good" });
        break;
      case "strangerKilled":
        // Folded into combatView's "N foe(s) down" message for every ordinary foe — EXCEPT the
        // Demon (creature 15), which gets its own design-verbatim kill line (US-13 Feedback:
        // "The Demon collapses into ash.") the generic dice overlay doesn't carry.
        if (e.creatureId === 15) out.push({ text: "The Demon collapses into ash.", tone: "good" });
        break;
      case "dragonSlain":
        break; // celebrated by the FeatCelebration overlay (feats.ts via useDispatchWithRolls), not a text notice
      case "crossedSpecial":
        // The Viper Pit crossing is shown by its dice overlay; only the Deep Pool needs a notice.
        if (e.special === SPECIAL_DEEP_POOL) out.push({ text: "The party wades through the Deep Pool…", tone: "neutral" });
        break;
      case "memberDied":
        if (!hasViper) out.push({ text: `${name(e.creatureId)} is slain!`, tone: "bad" });
        break;
      case "deadEnd":
        // Two flavors (e.retreat, SC-4-42): a fight retreat that hit a dead end bounces the party
        // straight back into the fight — say so explicitly, it changes what the player must do.
        // A plain exploration step into a dead end stays SILENT (handled-silence): the canvas
        // already shows the party didn't move, and a notice on every bumped wall is noise.
        if (e.retreat) {
          out.push({ text: `The way ${DIR_WORD[e.dir] ?? "out"} is a dead end — the party can't escape and must fight another round.`, tone: "bad" });
        }
        break;
      // Dead End rule (§6.3.2, "forced redraw", `variants.forcedRedraw`): SILENT, like a plain
      // deadEnd (handled-silence above) — the canvas already shows the party's real landing tile.
      // A notice here was tried and reverted: forcing a React state update (setNotices) the instant
      // the mutation promise resolves, ahead of the separate Convex subscription push, races the
      // client's own optimistic move animation and visibly bounces the party out of the tile it
      // already (correctly) landed on and back in again (engineAdapter.ts's `present`/`sync`
      // staleness — a pre-existing reconciliation gap this event was just the first to reliably
      // trigger). The mechanical detail is fully captured in the debug/game logs (gameLog.ts) for
      // anyone who needs it, with no risk to live presentation.
      case "deadEndCardSwapped":
        break;
      // Dead End rule: no card could be found that leaves a way on, so the party now stands where nothing
      // remains to explore. Play continues; leaving the Cave or quitting is up to the player (decision 2).
      case "deadEndNoViableExits":
        out.push({ text: "There are no viable exits left: every way the party can reach is explored, blocked or leads nowhere. You may play on, or quit.", tone: "bad" });
        break;
      case "spectreSlew":
        out.push({ text: `A Spectre's touch slays ${name(e.creatureId)}!`, tone: "bad" });
        break;
      case "memberRevived":
        out.push({ text: `The Magic Staff frees ${name(e.creatureId)} from stone — they rejoin the party.`, tone: "good" });
        break;
      case "petrifiedOut":
        out.push({ text: "No party members have been left alive by Medusa's gaze.", tone: "bad" });
        break;
      case "eyeForsaken":
        out.push(e.inert
          ? { text: "The Eye of God leaves its bearer — but the Sorcerer is dead, so the curse has no effect.", tone: "neutral" }
          : { text: "The Eye of God leaves its bearer — a curse settles on the party (−1 to every roll).", tone: "bad" });
        break;
      case "hazardFired": {
        const n = hazardNotice(e.hazard);
        if (n) out.push(n);
        break;
      }
      case "deepPoolDelay":
        out.push({ text: `The Giant needs ${e.loads} trips to carry the treasure across: ${plural(e.turns, "turn")} lost.`, tone: "neutral" });
        break;
      case "treasureDropped":
        out.push({ text: `${plural(e.count, "heavy treasure")} sinks into the Deep Pool — reclaim it on the way back.`, tone: "bad" });
        break;
      case "heavyDownForFight":
        out.push({ text: `${plural(e.count, "heavy treasure")} cast down for the fight — it lies on the floor until the issue is decided.`, tone: "neutral" });
        break;
      case "treasureReclaimed":
        out.push({ text: `You recover ${plural(e.count, "treasure")} from the Deep Pool.`, tone: "good" });
        break;
      case "mutinied":
        out.push({
          text: `${plural(e.deserters.length, "ally")} desert the party` +
            (e.treasures.length ? `, dropping ${plural(e.treasures.length, "item")}` : "") + "!",
          tone: "bad",
        });
        break;
      // Balm (6) and Staff (9) emit only a generic artifactUsed; the others have a companion
      // event (carpetUsed / secretDoorRevealed / …) handled below, so they're skipped here.
      case "artifactUsed":
        if (e.artifact === 6) out.push({ text: "The Healing Balm restores a fallen companion to life.", tone: "good" });
        // (Waking Gallery statues also emits artifactUsed 9, but its own `staffWake` line below tells that story instead.)
        else if (e.artifact === 9 && !events.some((ev) => ev.type === "staffWake")) out.push({ text: "The Magic Staff frees a companion from stone.", tone: "good" });
        break;
      case "carpetUsed":
        out.push({ text: "The Magic Carpet whisks the party to a new area, and is left behind.", tone: "neutral" });
        break;
      case "secretDoorRevealed":
        out.push({ text: `A secret stairway is revealed ${e.dir === DIR_DOWN ? "below" : "above"}.`, tone: "good" });
        break;
      case "dragonsLulled":
        out.push({ text: `The Charmed Flute lulls ${plural(e.count, "dragon")} to sleep.`, tone: "good" });
        break;
      case "vipersAsleep": // the Flute has just been played; nobody has chosen an exit yet
        out.push({ text: "The Flute's tune sends the vipers to sleep. The party may now cross the ledge unharmed — choose an exit.", tone: "good" });
        break;
      case "vipersLulled": // the crossing itself: the party simply walks on, and the "asleep" notice already said why it is safe
        break;
      case "wardedOff":
        out.push({ text: `The Talisman wards off ${name(e.creatureId)}.`, tone: "good" });
        break;
      case "ghoulsWarded":
        out.push({ text: "The party's Talisman wards off the Ghouls — they slink away unfought.", tone: "good" });
        break;
      case "statueAttacks":
        out.push({ text: e.returning ? "The Statue strikes the returning party — there is no retreat." : "The Statue comes alive and falls on the whole party.", tone: "bad" });
        break;
      case "statueDestroyed":
        out.push({ text: "The Statue is destroyed. The Lost Ruby is free.", tone: "good" });
        break;
      case "ghoulsAttack":
        break;   // announced by the fight surface itself (RevisedFightSurface), before the first roll
      case "leaderChosen":
        out.push({ text: `With no original adventurer left, the ${ALL_CREATURES[e.creatureId]?.name ?? "creature"} takes the lead — and counts as an original member from now on.`, tone: "neutral" });
        break;
      case "quarrelLooms":
        break;   // the choice dialog announces it
      case "medusaAverted":
        out.push({ text: e.by === "eye" ? "Medusa's gaze sweeps the party — but the Eye of God leaves her powerless; no one is stoned." : "Medusa's gaze sweeps the party — but the Wizard's Magic Staff turns it aside; no one is stoned.", tone: "good" });
        break;
      case "trapSprung": // the move-result trap indicator / confirm modal narrates an ordinary fall; these two add the WHY
        if (events.some((x) => x.type === "fightWon") && !e.guideLost && !e.deliberate) out.push({ text: "With the Ghouls gone, the floor gives way — the party plunges a level deeper!", tone: "bad" });   // the Trap is dealt with last, after a fight: no move indicator narrates this fall
        else if (e.guideLost) out.push({ text: "Without the Dwarf to guide it, the party is taken by the trap as it tries to leave.", tone: "bad" });
        else if (events.some((x) => x.type === "bellRoll")) out.push({ text: "A Trap among the cards the rope drew — the floor gives way and the party plunges a level deeper!", tone: "bad" }); // no move indicator follows a Bell Rope pull
        else if (e.deliberate) out.push({ text: "The party drops through the trap on purpose — any strangers below are not expecting you, so you have the advantage of surprise.", tone: "good" });
        break;
      case "medusaLooms":
        out.push({ text: "Medusa looms before her gaze can land — throw the Lotus Dust at her, or proceed and brave it.", tone: "neutral" });
        break;
      case "medusaSlept":
        out.push({ text: "The Lotus Dust settles over Medusa — she sleeps for two of your turns.", tone: "good" });
        break;
      case "medusaAsleep":
        out.push({ text: "Medusa slumbers on under the Lotus Dust — her gaze never lifts.", tone: "good" });
        break;
      case "sleeperWoke":
        out.push({ text: `The Lotus Dust has worn off — the ${name(e.creatureId)} you put to sleep is awake again.`, tone: "bad" });
        break;
      case "droppedRetaken": // the player just pressed the button; a blocking pop-up to confirm it would only be in the way
        break;
      case "sorcererSlain": // celebrated by the FeatCelebration overlay (feats.ts), not a text notice
        break;
      case "sorcererFelled": // the Sorcerer's-terms dialog (SorcererTerms.tsx) presents this, and
      case "sorcererSpared": // the teleport effect (TeleportEffect.tsx) the other two — no text notices
      case "partyTeleported":
        break;
      case "annihilated":
        out.push({ text: e.arrived
          ? `A ${name(e.creatureId)} tries to materialise behind you, but the Eye of God lies there, and its power annihilates it at once!`
          : e.floor
            ? `${name(e.creatureId)} appears, but the Eye of God lies here, and its power annihilates it!`
            : `The Eye of God annihilates ${name(e.creatureId)}!`, tone: "good" });
        break;
      case "eyeIgnored": // the Eye is in the area but does nothing to this foe
        out.push({ text: "The Eye of God is here, but it does not touch Ghouls. Only the Talisman wards them off.", tone: "bad" });
        break;
      case "statuePowerless":
        out.push({ text: "The Eye of God holds the Statue powerless — the Lost Ruby may be taken freely.", tone: "good" });
        break;
      case "deathPrevented":
        out.push({ text: `The Ring renders ${name(e.creatureId)} invincible — the blow fails!`, tone: "good" });
        break;
      // `unicornGuards` (bug fix 2026-08-02): only ever fires alongside a `reaction` event, which
      // — now that every Unicorn reaction carries `certain: true` — already narrates the guard
      // outcome above ("Friendly — but it stays to guard the chamber."); a second notice here
      // would double up.
      case "unicornGuards":
        break;
      case "unicornStepsBack": // also folded into the combat overlay (rollView.ts)
        out.push({ text: "The Unicorn steps back from the fight, indifferent now its Woman has fallen.", tone: "neutral" });
        break;
      case "chestShared": // the player's own choice: the party panel shows the result
        break;
      case "chestDropped":
        out.push({ text: "A bearer of the shared Treasure Chest was lost, so the chest has been put down. It must be picked up again.", tone: "bad" });
        break;
      case "unicornJoins": // also folded into the reaction and combat overlays (rollView.ts), which stand in for a notice
        out.push({ text: e.count > 1 ? "The Unicorns join your party!" : "The Unicorn joins your party!", tone: "good" });
        break;
      case "unicornHangsBack":
        out.push({ text: "The Unicorn hangs back from the fight. It will join you if you win.", tone: "neutral" });
        break;
      case "unicornDeparted":
        out.push(e.last
          ? { text: "With no Woman left, the lone Unicorn turns indifferent and is no longer one of your party. No one is left: the party does not survive.", tone: "bad" }
          : { text: "With no Woman left, the Unicorn leaves the party and stays behind to guard this place.", tone: "neutral" });
        break;
      case "chasmDescend":
        out.push({ text: "The party climbs down into the chasm.", tone: "neutral" });
        break;
      case "whirlpoolRoll": // rollView's single-die overlay (Task 16) — dragged/safe message + tone
        break;
      case "wellDraw":
        out.push({ text: "The bucket rises from the dark…", tone: "neutral" });
        break;
      case "bellRoll": // rollView's single-die overlay (Task 16) — vanish/toll/stir message + tone
        break;
      case "galleryStone":
        // The Staff no longer wakes the statues on entry (SC-EXT-11, issue #105), so they always stay stone here until a wake is chosen.
        out.push({ text: "The strangers here are stone — silent, waiting.", tone: "neutral" });
        break;
      case "staffWake":
        // One statue, or several (the player chose singly or as a group): never claim "every" when some stay stone.
        out.push({ text: e.creatureIds.length === 1
          ? `The Magic Staff blazes — the stone ${name(e.creatureIds[0]!)} cracks and stirs!`
          : `The Magic Staff blazes — ${e.creatureIds.length} stone figures crack and stir!`, tone: "neutral" });
        break;
      case "lairStash":
        // Ordering fix (T9 minor): when Harpies deliver straight to an already-placed Lair,
        // `stashOrDeliver` (chamber.ts) emits `lairStash` BEFORE `harpiesSteal` in the hazard's own
        // event batch — pushing this text in natural iteration order would read "the hoard glitters"
        // ahead of "Harpies swoop!", backwards (the theft should read first). When a companion
        // `harpiesSteal` fires in the SAME batch, its own case (below) narrates the delivery itself
        // (LAIR_DELIVERED_TEXT: the party is not in the Lair), right after the theft text, so skip it here. Fires
        // normally when the Lair is entered/placed independently of a theft (design US-04).
        if (!events.some((ev) => ev.type === "harpiesSteal")) {
          out.push(LAIR_STASH_TEXT);
        }
        break;
      case "pendingDropDelivered":
        // Special-areas revision (2026-08-08, SC-10.5-16): treasure dropped into a Chasm/Whirlpool
        // above has fallen through to land here — mirrors the Lair's own delivery notice above.
        out.push({ text: `Something has fallen through from above — ${itemList(e.treasureIds)} lie here.`, tone: "neutral" });
        break;
      case "cryptParked":
        out.push({ text: "A sealed crypt squats in the corner of this chamber.", tone: "neutral" });
        break;
      case "cryptRoll": // rollView's single-die overlay (Task 16) — trap/find message + tone
        break;
      case "desertionRoll":
        // Individual rolls are shown via the per-ally dice LANES (rollView's desertionView, Task 16)
        // — one lane per ally, no per-roll text notice here. The "party holds together" summary
        // (design US-09 Feedback) is still derived below, after every event has been scanned — it
        // needs to know whether ANY ally in the whole batch deserted, straight from `events` (not
        // from `out`), so silencing this case's own text doesn't affect it.
        break;
      case "wolfUnmoved":
        out.push({ text: "The Wolf is unmoved.", tone: "neutral" });
        break;
      case "harpiesSteal": {
        // "Toward their lair" vs "toward a lair you have not yet found" (design US-10 Feedback)
        // turns on whether the Lair is already on the map — inferred from a companion `lairStash`
        // in this SAME batch (`stashOrDeliver`, chamber.ts, emits it exactly when it delivers
        // straight to a placed Lair) rather than a redundant field on this event.
        const lairStashed = events.find((ev): ev is Extract<GameEvent, { type: "lairStash" }> => ev.type === "lairStash");
        out.push({
          text: `Harpies swoop! They snatch ${itemList(e.treasureIds)} and wheel away toward ${lairStashed ? "their lair" : "a lair you have not yet found"}.`,
          tone: "bad",
        });
        // Ordering fix (T9 minor, see the `lairStash` case above): the delivery line belongs right
        // after the theft line, not wherever `lairStash` happens to sit in the raw event order.
        if (lairStashed) out.push(LAIR_DELIVERED_TEXT);
        if (e.cursed) out.push({ text: "The Eye of God is torn away — its curse descends upon you.", tone: "bad" });
        break;
      }
      case "harpiesLurk":
        out.push({ text: "Harpies circle overhead, eyeing your baggage.", tone: "neutral" });
        break;
      case "quarrel": // rollView's side-by-side dice overlay (Task 16) — "flare"/loser-or-tie message
        break;
      case "quarrelFizzled":
        out.push({ text: "Tempers flare, but there's no one left to settle it with — the moment passes.", tone: "neutral" });
        break;
      case "spellRemap":
        out.push(
          e.fizzled
            ? { text: "A spell crackles through the cave… and finds nothing to grip.", tone: "neutral" }
            : { text: "A spell takes hold — the tunnel behind you folds in on itself and is elsewhere. Its secret doors are gone.", tone: "bad" },
        );
        break;
      case "thiefDetected":
        out.push({ text: "The strangers realise they have been robbed — they turn hostile and will attack unless you leave.", tone: "bad" });
        break;
      case "thiefPalmed":
        out.push({ text: `The Thief palms the ${treasureName(e.tid)}.`, tone: "good" });
        break;
      case "apprenticeTurned":
        out.push({ text: "The Apprentice's eyes go cold.", tone: "bad" });
        break;
      case "apprenticeStaysBehind":
        out.push({ text: "The Apprentice melts back into the dark.", tone: "neutral" });
        break;
      case "apprenticeWaits":
        out.push({ text: "The Sorcerer is dead, and the Apprentice watches you. Leave this area now, or she will turn on you.", tone: "bad" });
        break;
      case "apprenticeParts":
        out.push({ text: "The Apprentice does not follow. She stays behind in the chamber.", tone: "neutral" });
        break;
      case "sibylJoins":
        out.push({ text: "The Sibyl takes your side. She will not leave the cave.", tone: "good" });
        break;
      case "sibylDeclines":
        out.push({ text: "The Sibyl watches you with calm indifference, and stays where she is.", tone: "neutral" });
        break;
      case "sibylExamined":
        break; // the look is its own feedback (the fading card, SibylLook) — no toast on every look
      case "demonSpawned":
        out.push({ text: "Something vast and wrong now waits on your back-trail.", tone: "bad" });
        break;
      case "demonDispersed":
        out.push({ text: "The Demon claws at fallen rock, finds no purchase in the ruined dark, and disperses.", tone: "neutral" });
        break;
      case "demonUnfolds":
        out.push({ text: "The Demon unfolds from the shadows.", tone: "bad" });
        break;
      case "demonSlew":
        out.push({ text: `The Demon's malice claims ${name(e.creatureId)}!`, tone: "bad" });
        break;
      case "elixirDrunk":
        // rollView's single-die overlay (Task 16) — death/nothing/strength message + tone, verbatim
        // per design US-19 Feedback. `deathPrevented`/`eyeForsaken`/`itemsSpilled` (the ordinary death
        // machinery) still fire alongside this on the death band, each with their OWN notice, exactly
        // as any other "killing die-roll" site (e.g. Quarrel) — only this event's own text moved.
        break;
      // Holy Water's four outcomes (design US-20 Feedback, verbatim per mode, SC-EXT-24).
      case "holyWaterRevived":
        out.push({ text: `The stone sloughs away — ${allName(e.creatureId)} breathes again.`, tone: "good" });
        break;
      case "holyWaterStatueWoke":
        out.push({ text: `The stone cracks — the ${allName(e.creatureId)} stirs!`, tone: "neutral" });
        break;
      case "holyWaterMedusaDestroyed":
        out.push({ text: "The water sears the Medusa into mist.", tone: "good" });
        break;
      case "holyWaterFoeDestroyed":
        out.push({ text: `The water sears the ${allName(e.creatureId)} into mist.`, tone: "good" });
        break;
      case "holyWaterWeakened":
        out.push({ text: `The ${allName(e.creatureId)} recoils, diminished.`, tone: "good" });
        break;
      case "shieldWarded":
        // Design US-23 Feedback, verbatim per mode (SC-EXT-27) — fires only for a round the ward
        // actually bit, one notice per stranger it turned aside.
        out.push(
          e.mode === "weaken"
            ? { text: `The Shield dims the ${allName(e.creatureId)}'s power (−2).`, tone: "good" }
            : { text: `The Magic Shield turns the ${allName(e.creatureId)}'s power aside.`, tone: "good" },
        );
        break;
      // Bug fix 2026-08-09 (SC-EXT-40, card text): "the shield-bearer may match himself against a
      // spectre or demon, and the spectre or demon is simply ignored for that round" — fires INSTEAD
      // of a combatRoll for that match; no dice were rolled and neither side was harmed.
      case "spectreDeparts": // the chest Spectre's one round is over (also said in the combat overlay, rollView.ts, when dice were rolled)
        out.push({ text: "The Spectre disappears into the dark.", tone: "good" });
        break;
      case "shieldSaved":
        out.push({ text: `The Magic Shield saves ${name(e.creatureId)} — the blow fails!`, tone: "good" });
        break;
      case "shieldStalemate":
        out.push({ text: `The Magic Shield holds ${e.creatureIds.map(allName).join(", ")} at bay — neither side can land a blow this round.`, tone: "neutral" });
        break;
      case "scrollRead": {
        // Design US-21 Feedback, verbatim — handling the empty-destroyed (an all-magical group) and
        // empty-survivors (nothing left standing) edge cases sensibly rather than rendering a blank
        // clause. The standing curse notice always follows — the Scroll curses on every legal use.
        let text = "The words burn the air.";
        text += e.destroyed.length
          ? ` ${e.destroyed.map(allName).join(", ")} crumble to dust.`
          : " Nothing here is mundane enough to crumble.";
        if (e.survivors.length) text += ` The survivors — ${e.survivors.map(allName).join(", ")} — laugh.`;
        out.push({ text, tone: e.destroyed.length ? "good" : "neutral" });
        out.push({ text: "A curse settles on the party.", tone: "bad" });
        break;
      }
      case "islandJump":
        // Precise Locations (SC-10.5, house rule): narrates the jump itself; the mechanical outcome
        // (a Viper Pit fall or a Deep Pool treasure drop) is reported by the SAME viperPit/
        // treasureDropped events an ordinary crossing already emits, handled above.
        out.push({
          text: e.special === SPECIAL_VIPER_PIT
            ? "The party leaps for the island in the middle of the pit."
            : "The party swims for the island in the middle of the pool.",
          tone: "neutral",
        });
        break;
      case "strategyFallback":
        break; // an operator's concern (the game log), not the player's
      case "deployed": case "engaged": case "redeployed": case "strangerCasualty": case "fightStandoff": case "ghoulsDepart": case "scrollSurprise":
        break; // the revised round engine (`variants.combatRevision`) has no player surface yet
      default:
        assertNever(e);
        break;
    }
    // A spent hazard's card goes with the notices of its own events only (hazardCard.ts, ownerOf).
    const owner = ownerOf(e, events);
    if (owner !== undefined) for (let i = start; i < out.length; i++) out[i] = { ...out[i]!, hazard: owner };
  }
  // Desertion's "everyone stayed" summary (design US-09 Feedback: "The party holds together.") isn't
  // its own engine event — it's derived here from the batch of `desertionRoll`/`wolfUnmoved` events
  // the hazard emits (one per ally rolled or skipped): fires whenever Desertion had at least one
  // ally to consider and none of them actually left — including an all-Wolf-ally roster, which rolls
  // nothing at all (every ally is skipped) but should still read as "the party holds together", not
  // silence. Review fix (Task 10, SC-EXT-18): `wolfUnmoved` is now ALSO emitted by Medusa's petrify
  // loop and Mutiny's desertion, whose own skip must NOT count as Desertion activity — a Medusa turn
  // with a Wolf ally would otherwise wrongly append this line, and a Mutiny batch with one Wolf
  // immune and another ally actually deserting would show it alongside the `mutinied` notice,
  // contradicting it. Gated on `hazard === HAZARD_DESERTION` (the `wolfUnmoved` event's discriminant)
  // so only Desertion's own skips (and rolls) ever feed this summary.
  const desertionRolls = events.filter((e): e is Extract<GameEvent, { type: "desertionRoll" }> => e.type === "desertionRoll");
  const desertionWolfSkips = events.filter((e): e is Extract<GameEvent, { type: "wolfUnmoved" }> =>
    e.type === "wolfUnmoved" && e.hazard === HAZARD_DESERTION);
  const hadDesertionActivity = desertionRolls.length > 0 || desertionWolfSkips.length > 0;
  // With dice rolled, the Desertion overlay already says "The party holds together." — a second pop-up after it is redundant, so this notice
  // is only for the all-Wolf roster, where nothing rolls and so there is no overlay.
  if (hadDesertionActivity && desertionRolls.length === 0) {
    out.push({ text: "The party holds together.", tone: "good", ...(firedSpent(events, HAZARD_DESERTION) ? { hazard: HAZARD_DESERTION } : {}) });
  }
  // A Desertion or Quarrel among the Bell Rope's two extra cards: the Bell Rope's own dice are what show, so tell their results here.
  out.push(...bellRopeExtraNotices(events));
  // Mutiny and Desertion only ever touch ALLIES. With none in the party they fire and change nothing, which used to read as a stuck card
  // (Peter, 2026-11-04 items 5 and 6): say so. (A Mutiny that did make someone desert has its own notice; a Wolf's skip has its own too.)
  const fired = (hz: number) => events.some((e) => e.type === "hazardFired" && e.hazard === hz);
  if (fired(HAZARD_MUTINY) && !events.some((e) => e.type === "mutinied")) {
    const wolf = events.some((e) => e.type === "wolfUnmoved" && e.hazard === HAZARD_MUTINY);
    out.push({ text: wolf ? "Mutiny! Nobody deserts — the Wolf is unmoved." : "Mutiny! But there are no allies in the party to turn — the original adventurers stand firm.", tone: "neutral", hazard: HAZARD_MUTINY });
  }
  if (fired(HAZARD_DESERTION) && !hadDesertionActivity) {
    out.push({ text: "Desertion! But there are no allies in the party — only allies are ever tempted to leave.", tone: "neutral", hazard: HAZARD_DESERTION });
  }
  return out;
}

/** The strongest tone in a set of notices (bad ▸ good ▸ neutral) — for tinting a combined view. */
export function noticeTone(notices: Notice[]): Tone {
  if (notices.some((n) => n.tone === "bad")) return "bad";
  if (notices.some((n) => n.tone === "good")) return "good";
  return "neutral";
}
