import type { PlanMatch } from "./state";

// Player decisions. Multiplayer will later wrap these with a playerId.
export type GameAction =
  | { type: "move"; dir: number }
  | { type: "quit" }
  | { type: "exitCave" }
  | { type: "withdraw" }
  | { type: "takeTreasure"; ti: number; mi: number }
  | { type: "leaveTreasure" }
  | { type: "retakeDropped" } // (pickup, after a win) give each fighter back the heavy treasure it dropped to fight
  // Redistribute carried treasure (spec §"keep holdings… A player may redistribute treasure"):
  | { type: "moveTreasure"; from: number; to: number; idx: number } // give party[from].treasure[idx] to party[to]
  // Share a Treasure Chest between two or more living members (kg a multiple of 25, summing to 100), re-split it, or hand it back to one carrier.
  // `source`: the chest on the pickup floor (`state.treasures` index), one a member carries whole, or an existing shared group.
  | { type: "setChestShares"; source: { floor: number } | { member: number } | { chest: number }; shares: { mi: number; kg: number }[] }
  | { type: "dropChest"; chest: number }                              // put a shared chest down whole
  | { type: "dropTreasure"; mi: number; idx: number }               // drop party[mi].treasure[idx] onto the floor
  // Put in use (wield a Sword/Axe/Staff/Shield, wear the Ring/Talisman) or stow an item (wielding weapons, 2026-11-05). Dispatched
  // by the party panel like moveTreasure/dropTreasure; never offered via legalActions.
  | { type: "setBorne"; mi: number; idx: number; borne: boolean }
  | { type: "test" }
  | { type: "attack" }
  | { type: "resolveRound"; matches: PlanMatch[] } // resolve one round from a player-supplied pairing
  | { type: "chooseCasualty"; idx: number } // pick which of a losing pair falls (§"A Round of Fighting")
  | { type: "retreat"; dir: number } // flee a fight by any doorway/stair; a dead end means fight on
  | { type: "useArtifact"; artifact: number; target?: number; dir?: number }
  | { type: "proceed" } // decline the Medusa-pause throw: let her gaze (and the other hazards) fire
  // The Dwarf's choice at a trap (`variants.trapRules`, phase `trap`): be guided past it, or fall through it.
  | { type: "avoidTrap" }
  | { type: "fallThroughTrap" }
  | { type: "openChest" }
  // The Sibyl's free look (variants.sibyl, SC-SIB-8): at rest, examine the top of the large pack (no
  // `area`) or a face-down placed tile (`area` = its index in `state.areas`). Changes nothing — the
  // client reads the card from state and shows it only to the looking seat.
  | { type: "examineArea"; area?: number }
  // Extension kit (SC-EXT-5): descend the Chasm — legal only on a SPECIAL_CHASM tile, in explore or
  // encounter phase (design US-02). No dice; reuses `relocateDown` (one-way, no mirrored stair-up).
  | { type: "descendChasm" }
  // Extension kit (SC-EXT-7): draw one small card into the Well's chamber (design US-07). Legal on
  // a SPECIAL_WELL tile with a non-empty small pack, in explore OR encounter phase; repeatable every
  // turn (Resolved interpretation 4) — no spent flag.
  | { type: "drawFromWell" }
  // Extension kit (SC-EXT-8): pull the Bell Rope (design US-03), naming the puller by party index
  // (the "member picker" — same `mi` convention as takeTreasure/dropTreasure/setBorne). Legal on a
  // SPECIAL_BELL_ROPE tile in explore OR encounter phase, for a living member, ONCE per tile ever
  // (AF_BELL_SPENT on the area).
  | { type: "pullBellRope"; mi: number }
  // Extension kit (SC-EXT-13): enter the parked Crypt (design US-08). Legal only at rest (`explore`
  // phase — "the start of any turn", not the Chasm/Well/Bell Rope's mid-encounter escape-hatch
  // latitude, since the design gives the Crypt no "legal mid-encounter too" note) while standing on
  // the area `state.cryptCoord` names. No target/dir — the crypt is a per-area singleton.
  | { type: "enterCrypt" }
  // Precise Locations (§10.5, §8.2): jump from a doorway onto a Viper-Pit/Deep-Pool island without
  // leaving the tile — Peter's explicit house rule (2026-07-30 design sign-off), not the rulebook
  // itself. Legal only in `explore` phase, standing in a doorway sub-location of one of those two
  // specials (subLocation.ts's ISLAND_JUMP_SPECIALS). Viper Pit risks the same per-creature fatal
  // d6 as an ordinary crossing (`viperCrossing` reused verbatim); Deep Pool auto-drops any
  // non-Giant-carried heavy treasure exactly like an ordinary crossing (`deepPoolCrossing` reused
  // verbatim) — no roll. No target/dir: the destination is always this tile's own island.
  | { type: "jumpToIsland" }
  // Deep Pool/Viper Pit stationary reclaim (bug fix 2026-08-02): legal only in `explore` phase,
  // standing on one of these two specials, when the auto-dropped pile or the sunk bucket at the
  // party's EXACT current sub-location (§10.5) holds an eligible carrier's worth of treasure — a
  // living Giant for the Deep Pool, the Charmed Flute for the Viper Pit. Before this fix, reclaim
  // only ran on (re-)entry (`resolveAreaLoop`); a party already parked on the tile — having just
  // dropped treasure there themselves, or resting on an earlier visit's still-sunk treasure — had
  // no legal way to pick it up without first leaving by a doorway and walking back in.
  | { type: "reclaimTreasure" }
  // Test Mode (§Test Mode): arm/clear the next draw or reaction override. Rejected with `blocked`
  // on any game whose `state.testMode` isn't true (reduce.ts) — never legal in a real game.
  // The Sorcerer's terms (§The Sorcerer, `variants.sorcererTeleport`): legal only in the `sorcerer` phase,
  // straight after the fight in which he was defeated. Spare him on condition that he transports the party
  // and the treasure in the chamber to any discovered area (`area` indexes `state.areas`) — or slay him
  // as the fight would have (+30, every curse lifted, every Apprentice turns hostile).
  // A stranger strategy's decision (`variants.strangerLevel`): legal only while the fight is waiting on the strangers
  // (`fight.pending`). Applied by the driver, never accepted from a client (apps/web/convex). `fallback` records that the
  // named strategy's own answer was replaced by `standard`'s.
  | { type: "strangersAssignArtefacts"; strategyId: string; strategyVersion: number; allocations: { artifact: number; stranger: number }[]; fallback?: { from: string; reason: string } }
  // The revised round engine (`variants.combatRevision`): the party's formation decisions. `deploy` (defender: put at least as many
  // unengaged creatures in the front line as the attacker has), `engage` (attacker: pair its unengaged creatures one-to-one against
  // the deployed front line), `redeploy` (either side's surplus: join a match's front line or, for a caster, back it).
  | { type: "deploy"; creatures: number[] }
  // `moves` (the party attacking only) places the attacker's spares in the same action: a `redeploy` made against the matches the pairings create.
  | { type: "engage"; pairs: { party: number; stranger: number }[]; moves?: { creature: number; match: number; back: boolean }[] }
  | { type: "scroll"; use: "destroy" | "surprise" | "decline" }   // the attacker's Scroll option in a revised fight (`surprise` only in round 1)
  | { type: "redeploy"; moves: { creature: number; match: number; back: boolean }[] }
  // The strangers' counterparts, applied by the driver and never accepted from a client (like `strangersAssignArtefacts`).
  | { type: "strangersDeploy"; strategyId: string; strategyVersion: number; creatures: number[]; fallback?: { from: string; reason: string } }
  | { type: "strangersEngage"; strategyId: string; strategyVersion: number; pairs: { party: number; stranger: number }[]; fallback?: { from: string; reason: string } }
  | { type: "strangersRedeploy"; strategyId: string; strategyVersion: number; moves: { creature: number; match: number; back: boolean }[]; fallback?: { from: string; reason: string } }
  | { type: "strangersNominate"; strategyId: string; strategyVersion: number; nominated: number; fallback?: { from: string; reason: string } }
  | { type: "spareSorcerer"; area: number }
  | { type: "slaySorcerer" }
  | { type: "chooseLeader"; idx: number }          // R-07/R-10: no original member is left — this living ally becomes the party's leader, and counts as original from then on
  | { type: "chooseQuarrel"; members: number[] }   // R-14: the Quarrel's tie between equals — the party members (indices) that fight
  | { type: "stay" }   // the revised combat: remain in the area after the Sorcerer's death instead of leaving, and so meet the turncoat Apprentice
  | { type: "testPlaceArea"; dir: number; special: number }
  | { type: "testSetChamber"; strangers: number[]; treasures: number[]; hazards: number[] }
  // The two cards the next Bell Rope pull that stirs draws (SC-Test-13): one or two ids in total, the same lists as testSetChamber.
  | { type: "testSetBellCards"; strangers: number[]; treasures: number[]; hazards: number[] }
  | { type: "testForceReaction"; outcome: "friendly" | "indifferent" | "hostile" }
  // Next Roll Selector (2026-09-11, SC-Test-10): force the next raw d6 (`testForceDie`, one-shot)
  // or every raw d6 for the rest of the turn (`testForceAllDice`) — a lower-level alternative to
  // `testForceReaction` for rolls that aren't a reaction at all (combat, hazards, special areas).
  | { type: "testForceDie"; value: number }
  | { type: "testForceAllDice"; value: number }
  // A queue of raw d6 values, consumed one per `rollDieForState` call in order (a fight round rolls two dice). Used by the tutorial
  // (tutorial.ts) so its scripted fights come out as written; never legal outside Test Mode.
  | { type: "testForceDice"; values: number[] }
  | { type: "testClearOverrides" }
  // Discard every area card still in the pack, so exploration is over and the cave seals (the web view's sealed dead ends). Test Mode only.
  | { type: "testEmptyPack" };

// What happened — the reducer is the only producer; the UI never infers game facts.
// Encounter-resolution and fight events arrive with combat (Milestone C-2).
export type GameEvent =
  | { type: "moved"; area: number; level: number }
  | { type: "deadEnd"; dir: number; retreat?: true; whirlpool?: true } // retreat: the fight bounce-back, not a plain blocked move; whirlpool: a stairway onto the Whirlpool, which never opens
  // Dead End rule (§6.3.2, "forced redraw", `variants.forcedRedraw`): one per completed
  // reject-and-redraw cycle during a `move`, emitted ahead of the move's own final event(s).
  | { type: "deadEndCardSwapped"; removed: number; drawn: number; reason?: "deadEnd" | "sealed" }
  // Dead End rule: after the swap (or none was possible) the party stands where no way on remains, with cards left to draw.
  | { type: "deadEndNoViableExits" }
  | { type: "blocked" }
  | { type: "planRejected"; reason: string } // the submitted battle plan broke a pairing rule
  | { type: "drewChamber"; strangers: number[]; treasures: number[]; hazards: number[] }
  | { type: "enteredSpecial"; special: number }
  | { type: "gameOver"; gs: number }
  | { type: "hazardFired"; hazard: number }
  // Allies deserted (Mutiny): they revert to strangers and drop their treasure into the chamber.
  | { type: "mutinied"; deserters: number[]; treasures: number[] }
  | { type: "medusaGaze"; rolls: { creatureId: number; roll: number; petrified: boolean }[] } // a d6 per member
  | { type: "viperPit"; rolls: { creatureId: number; roll: number; died: boolean }[] } // a d6 per member crossing
  | { type: "eyeForsaken"; inert?: true } // the Eye of God was dropped or lost with its bearer — a curse falls on the party; `inert` (only when the Sorcerer is already dead, SC-11-38) says the curse is banked but has no effect
  | { type: "petrifiedOut" } // Medusa's gaze turned the WHOLE party to stone — the game ends
  | { type: "trapSprung"; level: number; guideLost?: boolean; deliberate?: boolean } // party fell through a trap to `level` (no climb back); `guideLost` (`trapRules`): the Dwarf was gone, so the trap took the party as it tried to leave; `deliberate`: the fall was chosen, or the party walked into a known trap (SC-7.2-19)
  | { type: "trapAvoided" } // a dwarf guided the party safely past a trap
  | { type: "trapLooms" } // `trapRules`: a Dwarf-guided party meets a trap — play pauses for the Dwarf's choice
  | { type: "memberDied"; creatureId: number }
  | { type: "strangerKilled"; creatureId: number }
  // A creature felled a Dragon single-handed (one front fighter, no caster backer): `creatureId` is the
  // slayer's creature, `kills` its running tally (also its +1-per-kill fighting bonus). Emitted right
  // after the generic `strangerKilled` so the UI can celebrate it (rulebook §Dragon).
  | { type: "dragonSlain"; creatureId: number; kills: number }
  | { type: "sorcererSlain" } // the Sorcerer himself has been defeated — the cave's master is no more
  // The Sorcerer lost his match but, with `variants.sorcererTeleport`, is not yet slain: the party may spare him
  // once the fight is over (the `sorcerer` phase). Followed by `sorcererSlain` or `sorcererSpared`.
  | { type: "sorcererFelled" }
  | { type: "sorcererSpared" } // spared, on condition that he transports the party (a `partyTeleported` follows)
  // The party and the chamber's treasure were carried by magic from area `from` to area `to` (indices into
  // `state.areas`), on level `level`.
  | { type: "partyTeleported"; from: number; to: number; level: number; treasureIds: number[] }
  | { type: "spectreSlew"; creatureId: number }
  | { type: "memberRevived"; creatureId: number } // a stoned member freed by a returning Wizard's Magic Staff
  // `certain` (bug fix 2026-08-02): set only when the leader's hostileMax/indiffMax make `outcome`
  // the same regardless of the roll (currently only the Unicorn, hostileMax 0/indiffMax 0 — always
  // friendly) — the die is still genuinely rolled (state.seed advances, for replay parity), but has
  // no informational content, so the UI (rollView.ts) skips the dice overlay for it.
  | { type: "reaction"; outcome: "hostile" | "indifferent" | "friendly"; roll: number; certain?: true }
  | { type: "pacified" } // a 3rd indifferent test — the strangers are now permanently indifferent to this party
  | { type: "strangersJoined"; count: number }
  | { type: "fightStarted"; surprise: number }
  // Stranger loadout: a stranger picked up a fight artefact lying in the chamber (Peter's default heuristic).
  | { type: "strangerEquipped"; creatureId: number; artifact: number }
  | { type: "strategyFallback"; from: string; reason: string } // a stranger strategy's decision was replaced by `standard`'s
  // An invulnerable Ring bearer (level 4+) was defeated: it disappears with the Ring, leaving its other gear behind.
  | { type: "strangerVanished"; creatureId: number; artifact: number }
  // One resolved pairing in a fight round: the party side and the enemy side, each with its
  // raw d6 (`*Roll`) and modified total (`*Total`). The UI shows both rolls side by side.
  | {
      type: "combatRoll";
      party: string;
      enemy: string;
      partyRoll: number;
      enemyRoll: number;
      partyTotal: number;
      enemyTotal: number;
      result: "partyWon" | "enemyWon" | "tie";
      // The sum behind each total, for the dice pop-up: the side's total effective strength and what was added to its die.
      // Sent by the revised round engine only.
      partyStrength?: number;
      enemyStrength?: number;
      partyMods?: { label: string; value: number }[];
      enemyMods?: { label: string; value: number }[];
    }
  // Revised round engine: what each side put where. Indices are `state.party` / `state.strangers` positions at the time.
  | { type: "deployed"; side: "party" | "strangers"; creatures: number[] }
  | { type: "engaged"; pairs: { party: number; stranger: number }[] }
  | { type: "redeployed"; side: "party" | "strangers"; moves: { creature: number; match: number; back: boolean }[] }
  | { type: "strangerCasualty"; nominated: number; victim: number; roll: number } // a stranger pair lost: `nominated` falls on 4-6, else the other (creature ids)
  | { type: "scrollSurprise" } // the Scroll used in round 1 for +1 to the surprise bonus (revised combat)
  | { type: "ghoulsDepart" } // the Ghouls' one round is over: any left withdraw to their lair and the combat ends (revised combat, Peter 20-OCT-2026)
  | { type: "spectreDeparts" } // the chest Spectre's one round is over and it vanishes (revised combat, Peter 14-OCT-2026)
  | { type: "fightStandoff" } // no side can continue a match, make one or break a stalemate: the fight is over and the party must withdraw (after a one-way fall, with no exit, the fight just ends and the strangers stay in the chamber)
  | { type: "fightWon" }
  // A losing pair's casualty was decided: `roll` is the d6, `gotPreference` whether 4-6 honoured the choice.
  | { type: "casualtyChosen"; creatureId: number; roll: number; gotPreference: boolean }
  | { type: "crossedSpecial"; special: number }
  | { type: "treasureDropped"; count: number }
  | { type: "deepPoolDelay"; loads: number; turns: number } // R-30: a Giant had to make more than one trip
  | { type: "treasureReclaimed"; count: number }
  | { type: "artifactUsed"; artifact: number }
  | { type: "chestOpened"; result: number }
  | { type: "rubyTaken" }
  | { type: "statueAroused" } // the Lost-Ruby statue slew the member who tried to wrest it (labels the dice overlay)
  | { type: "wardedOff"; creatureId: number }
  | { type: "ghoulsAttack"; count: number } // the revised combat: the Ghouls fall on the party as a party of their own, one per creature
  | { type: "ghoulsWarded" } // a party member's Talisman turned the Ghouls away (card)
  | { type: "medusaAverted"; by?: "eye" } // (`by: "eye"`: the Eye of God made her powerless) // a Wizard's Magic Staff turned Medusa's gaze aside — no one stoned (card)
  // The Medusa pause (§Lotus Dust "Works on MEDUSA"): the party entered her lair holding Lotus Dust,
  // so the hazards are held while the player decides to throw the dust at her or proceed.
  | { type: "medusaLooms" }
  | { type: "medusaSlept"; until: number } // the dust is thrown — she sleeps while the thrower's turn <= until
  | { type: "medusaAsleep" } // entered while she sleeps — no gaze this entry
  | { type: "sleeperWoke"; creatureId: number } // a Lotus-slept stranger's two turns have lapsed: it is awake again on re-entry
  | { type: "droppedRetaken"; count: number } // fighters reclaimed the heavy treasure they dropped to fight
  | { type: "annihilated"; creatureId: number; floor?: true; arrived?: true } // `floor`: the Eye was lying in the area, not carried (issue #77); `arrived`: a Demon destroyed the moment it materialised where the Eye lies
  | { type: "eyeIgnored"; creatureId: number } // the Eye of God is in the area but does nothing to this foe (the Ghouls)
  | { type: "statuePowerless" }
  | { type: "statueAttacks"; returning: boolean } // the revised combat: the Lost Ruby's Statue fights the whole party (`returning`: it struck on re-entry)
  | { type: "statueDestroyed" } // the Statue is beaten: the Ruby is free
  | { type: "deathPrevented"; creatureId: number }
  | { type: "unicornGuards"; creatureId: number }
  | { type: "chestShared"; bearers: { creatureId: number; kg: number }[] } // a Treasure Chest is now carried by several members
  | { type: "chestDropped" }                                              // a shared chest was put down because a bearer was lost
  | { type: "unicornJoins"; count: number } // a Unicorn set apart from its group joins the party (`unicornApart`, GitHub #83)
  | { type: "unicornStepsBack"; count: number } // the Woman a Unicorn fought beside has fallen: it steps back from the fight, indifferent (`unicornApart`, GitHub #83)
  | { type: "unicornHangsBack"; count: number } // a Unicorn stays out of a fight against its group when the party holds a Woman (`unicornApart`, GitHub #83)
  | { type: "leaderChosen"; creatureId: number }   // R-07/R-10: an ally became the party's leader (original)
  | { type: "quarrelLooms" }                       // R-14: the Quarrel needs the player to choose between equals
  | { type: "unicornDeparted"; creatureId: number; last?: true }
  | { type: "carpetUsed"; dir: number }
  | { type: "dragonsLulled"; count: number }
  | { type: "vipersLulled" }   // the crossing itself: the vipers sleep, so nobody rolls
  | { type: "vipersAsleep" }    // the Flute has just been played at the pit; the party has not yet chosen to cross
  | { type: "secretDoorRevealed"; dir: number }
  // A downed (slain or petrified) member's items — wielded, worn and carried alike — spilled onto the chamber floor
  // (§Medusa "anything they were carrying can be taken", plan ④a / I-12).
  | { type: "itemsSpilled"; creatureId: number; items: number[] }
  // Heavy treasure cast down at a PvP declaration (§388 "left on the area card until the issue is
  // decided", spec I-9). Distinct from treasureDropped, which is the DEEP POOL sinking — reusing
  // that type made the UI announce a pool where there was only a brawl. Emitted only by multi-fight.
  | { type: "heavyDownForFight"; count: number }
  // Extension kit special-area events (design US-02/US-05, SC-EXT-5/SC-EXT-6):
  | { type: "chasmDescend" } // the party chose to climb down the Chasm — a fresh card one level down
  | { type: "whirlpoolRoll"; roll: number; dragged: boolean } // crossing the Whirlpool's shallows: 1-2 drags the party down
  // Extension kit (SC-EXT-7): the Well drew one small card into the current chamber (design US-07).
  | { type: "wellDraw" }
  // Extension kit (SC-EXT-8): the Bell Rope's visible d6 and its band outcome (design US-03).
  // `creatureId` is the PULLER's creature id (not a party index — the index may go stale for
  // "vanish", where the puller is spliced out of `party` entirely). Deviates from the design brief's
  // literal `memberId` field name for consistency with every other id-reporting event in this union
  // (memberDied/memberRevived/itemsSpilled all key off `creatureId`); the VALUE is exactly what that
  // name described. 1 = vanish (Desertion semantics: removed with everything carried, not dead, not
  // revivable); 2-3 = toll (foreboding narration only, no mechanical effect); 4-6 = stir (two cards
  // drawn into the area, withdraw blocked this turn).
  | { type: "bellRoll"; roll: number; outcome: "vanish" | "toll" | "stir"; creatureId: number }
  // Extension kit (SC-EXT-10): the Gallery petrified some of THIS entry's freshly-drawn creatures
  // on sight (design US-06) — `creatureIds` lists only the newly-stoned ones, not statues reloaded
  // from an earlier visit (those produce no fresh notice).
  | { type: "galleryStone"; creatureIds: number[] }
  // Extension kit (SC-EXT-11): a Staff-Wizard chose to wake one or all Gallery statues (issue #105;
  // design US-06 / Resolved-14) — the woken rejoin `strangers` as ordinary creatures.
  | { type: "staffWake"; creatureIds: number[] }
  // Extension kit (SC-EXT-12): Harpies-stolen treasure landed on the Lair's floor — either spilled
  // on the Lair's own placement/entry, or delivered straight there by a later theft (design US-04).
  | { type: "lairStash"; treasureIds: number[] }
  // Special-areas revision (2026-08-08, SC-10.5-16): treasure dropped into a Chasm/Whirlpool above
  // has landed here, the moment this specific area is genuinely entered — mirrors `lairStash` but
  // keyed by coordinate (`state.pendingDrops`) rather than a single well-known destination, since
  // any number of distinct Chasm/Whirlpool tiles can each have their own pending target below.
  | { type: "pendingDropDelivered"; treasureIds: number[] }
  // Extension kit (SC-EXT-13): a Crypt/Gems card was freshly drawn and parked in this area (design
  // US-08 on-screen text: "A sealed crypt squats in the corner of this chamber."). Fired once, the
  // moment `classify` sets `cryptCoord` for a genuinely new draw — never on a reload/revisit.
  | { type: "cryptParked" }
  // Extension kit (SC-EXT-13): the Crypt's visible d6 and its band outcome (design US-08). 1-2 is an
  // unavoidable trap (whole-party `relocateDown`, no Dwarf exemption); 3-6 converts the parked crypt
  // into ordinary floor treasure id 21 (Crypt/Gems, ready for a normal carry-gated pickup).
  | { type: "cryptRoll"; roll: number; outcome: "trap" | "find" }
  // Extension kit (SC-EXT-14): one visible d6 for a status-1 ALLY rolled by Desertion (design US-09).
  // `creatureId` (not a party index — deliberately deviates from the design brief's literal
  // `memberId`, for the same post-splice-safety reason as `bellRoll.creatureId`, SC-EXT-8: a
  // deserting ally is spliced out of `party`, so an index would go stale). `deserted` true = removed
  // from the game outright, with everything carried (Bell Rope vanish semantics, SC-EXT-8). `items`
  // is a snapshot of the ally's carried treasure ids at roll time (design US-09 Feedback: "taking
  // [treasure list]") — present whatever the outcome, but only meaningful (and only ever shown) when
  // `deserted` is true; `[]` when they carried nothing.
  | { type: "desertionRoll"; creatureId: number; roll: number; deserted: boolean; items: number[] }
  // Extension kit (SC-EXT-14/18, design US-18): a Wolf was skipped by a hazard it's immune to —
  // Desertion's rolls, Medusa's petrify dice, or Mutiny's desertion — with its own visible notice
  // ("The Wolf is unmoved.") so the immunity is seen, not silent. `hazard` (a HAZARD_* id) names
  // WHICH hazard skipped it — review fix (Task 10): reusing the SAME bare event for all three
  // sites let a Medusa- or Mutiny-sourced skip masquerade as Desertion activity in the presentation
  // layer's derived "The party holds together." summary (`apps/web/eventNotices.ts`), which must
  // count only a Desertion-caused skip.
  | { type: "wolfUnmoved"; hazard: number }
  // Extension kit (SC-EXT-15): Harpies actually struck (design US-10) — every living member's
  // artifacts (borne AND carried alike) are gone. `treasureIds` is the full stolen list (never
  // empty — this only fires when the party DOES hold artifacts, the mirror image of the park
  // condition below); `cursed` is true when the Eye of God (13) was among them, invoking the
  // forsaken curse (`state.curses += 1`, design Resolved-8) — carried on this event, rather than
  // the base game's `eyeForsaken`, because the design mandates its OWN wording here ("The Eye of
  // God is torn away — its curse descends upon you."), distinct from a bearer's death.
  | { type: "harpiesSteal"; treasureIds: number[]; cursed: boolean }
  // Extension kit (SC-EXT-15): Harpies parked instead of striking — the party holds no artifacts,
  // or holds the Talisman (design US-10). The card keeps lurking in the area (Medusa/Ghouls
  // pattern, hazards.ts) and re-checks on every re-entry.
  | { type: "harpiesLurk" }
  // Extension kit (SC-EXT-16): Quarrel's one-round mini-fight (design US-11) between the two
  // highest effective-fs living members (Wolf 20 / Lion 16 excluded; ties by roster order). Both
  // dice are always shown, win or tie. `aId`/`bId`/`loserId` are creature ids, not party indices —
  // the loser's own death never removes them from `party` (status flips to 3, same as any other
  // death), so an index would stay valid too, but creature id keeps this event self-describing and
  // consistent with `bellRoll`/`desertionRoll`'s convention. `loserId` is null on a tie (no harm).
  | { type: "quarrel"; aId: number; bId: number; aRoll: number; bRoll: number; loserId: number | null;
      /** What each side fought on: strength, then roll plus the party dice bonus. Absent in events recorded before GitHub #91. */
      aFs?: number; bFs?: number; aTotal?: number; bTotal?: number;
      /** Creature ids (a, b or both) whose magic the other's Magic Shield nullified for the duel (GitHub #91). */
      warded?: number[] }
  // Extension kit (SC-EXT-16): Quarrel drew but found fewer than two eligible combatants (Wolf/Lion
  // excluded, dead/stone members ineligible) — it fizzles with no roll and no effect.
  | { type: "quarrelFizzled" }
  // Extension kit (SC-EXT-28): the Spell hazard's remap-on-draw (design US-22). `fizzled` is true
  // when `prev` wasn't an eligible un-destroyed, non-gateway tunnel (chamber/gateway/collapsed/no
  // prev) or the large pack was empty — no state change. False means `prev`'s card value was
  // spliced back into the remaining large pack and the area replaced with a freshly-drawn,
  // `AF_UNRESOLVED` (face-down) card, mirrored-stairs/secret-door history gone.
  | { type: "spellRemap"; fizzled: boolean }
  // Extension kit (SC-EXT-19, design US-17): a `takeTreasure` lift during a Thief-unlocked pickup
  // (`state.thiefPickup`, reduce.ts's `settlePacifiedArea`) — treasure an indifference-pacified
  // area's strangers would otherwise still guard. `tid` is the lifted treasure id (design Feedback:
  // "The Thief palms the [item]."); fires once per successful lift, never for an ordinary pickup.
  | { type: "thiefPalmed"; tid: number }
  // R-33 (Peter, §Thief): the theft turns the strangers hostile; they attack on the next turn unless the party leaves.
  | { type: "thiefDetected" }
  // Extension kit (SC-EXT-20, design US-14/Resolved-7): the Sorcerer's death instantly breaks
  // every Apprentice ally's loyalty — `count` how many turned (normally one), `items` the pooled
  // treasure ids dropped into the chamber floor (`revertApprenticesOnSorcererDeath`, effects.ts).
  | { type: "apprenticeTurned"; count: number; items: number[] }
  // Extension kit (SC-EXT-20, design US-14): an Apprentice ally never leaves the cave — a
  // successful `exitCave` drops her from the scored party (`count`, normally one) rather than
  // let her escape with the rest.
  | { type: "apprenticeStaysBehind"; count: number }
  // The revised combat (Peter, 14-OCT-2026): the Sorcerer is dead but she has not turned yet — the party may leave (`apprenticeParts`:
  // she is left behind, her goods on the floor) or stay (`apprenticeTurned`: she joins the strangers there and they attack).
  | { type: "apprenticeWaits"; count: number }
  | { type: "apprenticeParts"; count: number }
  // The Sibyl (variants.sibyl, SC-SIB-5): her one-time test. `sibylJoins` — she is friendly and now
  // travels with the party (`state.hasSibyl`); `sibylDeclines` — she is indifferent and stays in the
  // chamber, never to be tested again by this party.
  | { type: "sibylJoins" }
  | { type: "sibylDeclines" }
  // Fired by `examineArea`. Deliberately carries NO card content — the event is broadcast to rivals
  // in multiplayer, who learn only that this seat consulted the Sibyl (SC-SIB-8).
  | { type: "sibylExamined"; card?: number } // `card`: the top of the large pack, for a look at the pack (the client no longer holds the packs)
  // Extension kit (SC-EXT-21, design US-13/Resolved-6): a freshly-drawn Demon materializes into
  // `prev`'s contents instead of joining the chamber it was drawn in (`spawnDemon`, chamber.ts).
  | { type: "demonSpawned" }
  // Extension kit (SC-EXT-21): the area the Demon would have materialized into was collapsed by
  // an Earthquake (`AF_DESTROYED`) — it can't take form there and disperses outright, no state
  // change beyond this notice (design US-13/Resolved-6).
  | { type: "demonDispersed" }
  // Extension kit (SC-EXT-21): the party has (re-)entered — or withdrawn back into — the Demon's
  // area: a forced hostile encounter, no reaction test, "like always-hostile" (design US-13).
  | { type: "demonUnfolds" }
  // Extension kit (SC-EXT-21): an unfightable, unengaged Demon follows the Spectre's own
  // auto-slay rule (Resolved-6) — `creatureId` is the slain PARTY member (mirrors `spectreSlew`'s
  // own field, a separate event only because the design's flavour text is Demon-specific).
  | { type: "demonSlew"; creatureId: number }
  // Extension kit (SC-EXT-22, design US-19): the Elixir's outcome — `creatureId` the drinker,
  // `roll` the visible d6 (1 death, 2-3 nothing, 4-6 permanent +2 fs). `outcome` mirrors the
  // roll band as a discriminant for the presentation layer, so it needn't re-derive it from
  // `roll`. Fires alongside the generic `artifactUsed{artifact:15}` and, on the death band, the
  // ordinary death machinery's own events (`deathPrevented` if the Ring saves the drinker, else
  // `eyeForsaken`/`itemsSpilled`) exactly as any other "killing die-roll" site.
  | { type: "elixirDrunk"; creatureId: number; roll: number; outcome: "death" | "nothing" | "strength" }
  // Extension kit (SC-EXT-24, design US-20): Holy Water's four outcomes, one event per mode —
  // `holyWaterTargets` (effects.ts) is the shared source of truth both `selectors.ts` and
  // `reduce.ts`'s useArtifact case 16 read to build/interpret the target picker (design "target
  // picker listing every legal target in the current area").
  // REANIMATE a stone PARTY member: "The stone sloughs away — [name] breathes again."
  | { type: "holyWaterRevived"; creatureId: number }
  // REANIMATE a Gallery statue: wakes into `state.strangers` for an immediate, normal reaction test
  // (mirrors the Staff's group wake, SC-EXT-11, for a single creature). "The stone cracks — the
  // [creature] stirs!" (design US-06's own wording for this same action).
  | { type: "holyWaterStatueWoke"; creatureId: number }
  // DESTROY the area's lurking Medusa marker outright — no dice, stops lurking forever. No
  // `creatureId`: Medusa is a hazard (HAZARD_MEDUSA), not a creature with an id of her own.
  | { type: "holyWaterMedusaDestroyed" }
  // DESTROY a Spectre (9) or Demon (15) stranger/lurker in the area outright — no fight, no score.
  | { type: "holyWaterFoeDestroyed"; creatureId: number }
  // WEAKEN the Sorcerer (11) or an Apprentice (14) present in the area — −2 mp for the rest of the
  // game (`state.holyWaterOnSorcerer`/`holyWaterOnApprentice`, combatPlan.ts's `enemyMP`), stacking
  // with Lotus Dust/Eye of God, floor 0.
  | { type: "holyWaterWeakened"; creatureId: number }
  // Extension kit (SC-EXT-25, design US-21): the Scroll, read by any living human present — no
  // reader selection (Resolved-10). `destroyed` are the area's strangers with mp===0 (creature ids,
  // duplicates allowed), removed with no score; `survivors` are the mp>0 strangers left standing
  // (a fight already on continues against them). Always curses the party (`state.curses += 1`) —
  // the presentation layer's own "A curse settles on the party." notice follows unconditionally.
  | { type: "scrollRead"; destroyed: number[]; survivors: number[] }
  // Extension kit (SC-EXT-27, design US-23): the Magic Shield's pairing-scoped ward actually bit in
  // a resolved fight round — `creatureId` the warded stranger, `mode` "nullify" (an ordinary foe's
  // mp fully zeroed) or "weaken" (the Sorcerer/Apprentice's partial resistance takes the ward's own
  // extra −2, stacking with Lotus Dust/Holy Water/Eye, floor 0). Fires once per stranger the ward
  // actually reduced (base mp>0) in `resolvePlannedRound` — never for a stranger with mp===0
  // already (nothing to turn aside) and never merely because the Shield is in play.
  | { type: "shieldWarded"; creatureId: number; mode: "nullify" | "weaken" }
  // Bug fix 2026-08-09 (SC-EXT-40, card text: "the shield-bearer may match himself against a
  // spectre or demon, and the spectre or demon is simply ignored for that round; neither it nor
  // the shield bearer will be killed"): fires INSTEAD of `combatRoll` for a match whose front
  // qualifies to face its magic-only foe(s) SOLELY via the Magic Shield (no real magic, no
  // Sword/Axe) — no dice, no casualty either side. `creatureIds` names the foe(s) held at bay.
  | { type: "shieldStalemate"; creatureIds: number[] }
  // Precise Locations (§10.5, §8.2): narrates a jumpToIsland — the mechanical roll/drop is reported
  // by the SAME `viperPit`/`treasureDropped` events an ordinary crossing already emits (special.ts
  // is reused verbatim for the risk); this event exists only so the presentation layer can tell
  // "jumped to the island" apart from "crossed and left."
  | { type: "islandJump"; special: number }
  // Test Mode (§Test Mode): acknowledges one of the four test-* actions above. Purely
  // informational — the TestControlsPanel (apps/web) already shows the armed override directly.
  | { type: "testAreaQueued"; dir: number; special: number }
  | { type: "testChamberQueued"; strangers: number[]; treasures: number[]; hazards: number[] }
  | { type: "testBellCardsQueued"; strangers: number[]; treasures: number[]; hazards: number[] }
  | { type: "testReactionQueued"; outcome: "friendly" | "indifferent" | "hostile" }
  | { type: "testDieQueued"; value: number }
  | { type: "testAllDiceQueued"; value: number }
  | { type: "testDiceQueued"; values: number[] }
  | { type: "testOverridesCleared" }
  | { type: "testPackEmptied"; discarded: number }; // testEmptyPack: how many undrawn area cards were set aside
