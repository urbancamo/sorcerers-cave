// Extension kit (SC-EXT-17): aliases `ALL_CREATURES` (base + kit, SC-EXT-2) so a kit ally
// (creature id 14-20) in the front line or backing a fight doesn't crash this lookup — every
// call here indexes by an actual party member's `creatureId`, never enumerates the array, so
// this is byte-identical for ids 0-13 (the only ids a kit-off game can ever hold).
import { ALL_CREATURES as CREATURES } from "./data/creatures";
import type { GameState, PartyMember } from "./state";
import { eyePresent, activeCurses } from "./effects";
import { swordBonus, axeBonus, staffBonus } from "./capabilities";
import { inUse } from "./loot";

const T_MAGIC_SWORD = 3;
const T_MAGIC_STAFF = 9;
const T_THE_RING = 10;
const T_MAGIC_AXE = 17; // extension-kit artifact (SC-EXT-26, design US-24) — Sword's bonus-table shape, different roster

/** A side's total in one match: its strength plus the die and its bonuses, never below nothing. A die cannot boost a side with no
 *  strength — a Spectre's or Demon's attack nullified by a Magic Shield stays nothing, whatever is rolled (Peter, 04-DEC-2026). */
export const fightTotal = (strength: number, roll: number, bonus: number): number => (strength > 0 ? Math.max(0, strength + roll + bonus) : 0);

export function isCaster(member: PartyMember): boolean {
  return CREATURES[member.creatureId]!.mp > 0;
}

// The party's artefact effects apply only while the item is in use (wielded or worn), not merely carried (loot.ts).
const holds = inUse;

/** Front-line fighting strength: FS + dragon-kills + a caster's magical power + Magic Sword bonus (spec §9.3).
 *  A Priest or Wizard fighting hand-to-hand uses its TOTAL strength — fighting strength PLUS magical power
 *  (§FIGHTS) — just as an enemy caster does. The Eye nullifies magic & artefacts. */
export function frontStrength(member: PartyMember, state?: GameState): number {
  const c = CREATURES[member.creatureId]!;
  // A caster in the front line adds its magical power (staff-boosted, nullified by the Eye); 0 for non-casters.
  // Extension kit (SC-EXT-22): `fsBonus` (an Elixir's permanent +2, design US-19) is a trait of the
  // member, like `dragonKills` — always counted, never nullified by the Eye (which zeroes only magic
  // and artefacts, see below).
  let s = c.fs + member.dragonKills + (member.fsBonus ?? 0) + casterMP(member, state);
  const artefactsPowerless = state ? eyePresent(state) : false;
  if (!artefactsPowerless && holds(member, T_MAGIC_SWORD)) s += swordBonus(member.creatureId); // Hero class +2, Man/Woman class +1
  // Extension kit (SC-EXT-26, design US-24): the Magic Axe — a Sword-shaped bonus table, but a
  // different roster and a flat rate for the four human-ish classes it does favour (no Hero/W-Hero
  // premium the Sword has); the Dwarf's own +3 makes the kit's extra Dwarf card worth fielding. Any
  // OTHER bearer (Ogre, Priest, Wizard, …) still carries the Axe — for `combatPlan.ts`'s
  // possession-only Demon predicate (SC-EXT-21) — but draws no strength from it.
  if (!artefactsPowerless && holds(member, T_MAGIC_AXE)) s += axeBonus(member.creatureId); // Dwarf +3, Hero/Man/Woman class +1
  if (member.potionActive) s += 2; // Strength Potion (consumable; not nullified by the Eye)
  return s;
}

/** Background magical power a caster contributes: MP + Magic Staff bonus (spec §9.3). The Eye zeroes all magic. */
export function casterMP(member: PartyMember, state?: GameState): number {
  if (state && eyePresent(state)) return 0; // the Eye renders all magic powerless (§ Eye of God)
  const c = CREATURES[member.creatureId]!;
  let mp = c.mp;
  if (holds(member, T_MAGIC_STAFF)) mp += staffBonus(member.creatureId); // Priest class +1, Wizard class +2
  return mp;
}

/** Bonus added to every PARTY die roll this fight: +1 if any living member holds The Ring (Eye negates it), minus curses. */
export function partyRollBonus(state: GameState): number {
  const ring = !eyePresent(state) && state.party.some((m) => (m.status === 0 || m.status === 1) && holds(m, T_THE_RING));
  return (ring ? 1 : 0) - activeCurses(state);
}
