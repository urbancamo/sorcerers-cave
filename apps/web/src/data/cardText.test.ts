import { describe, it, expect } from 'vitest';
import { ALL_CREATURES, canCarry, canUseArtifact, type PartyMember } from '@sorcerers-cave/engine';
import { cardText } from './cardText';

describe('cardText', () => {
  it('writes artifact wording from the manual', () => {
    expect(cardText('artifact', 'Strength Potion')).toMatch(/\+2 for one fight/);
  });

  it('builds creature wording from the engine numbers', () => {
    expect(cardText('creature', 'Dragon')).toMatch(/^Fighting strength \d+/);
  });

  it('describes heavy treasure from its weight and points', () => {
    expect(cardText('treasure', 'Silver')).toBe('Heavy treasure (25 kg), worth 5 points.');
  });

  it('has nothing to say about hazards or unknown names', () => {
    expect(cardText('hazard', 'Pit')).toBeNull();
    expect(cardText('creature', 'Nobody')).toBeNull();
  });
});

// Issue #148: who can carry and use artefacts must be plain on the card itself.
describe('cardText and artefacts', () => {
  it('says which creatures can carry artefacts but not use most of them', () => {
    for (const name of ['Ogre', 'Giant', 'Troll']) expect(cardText('creature', name), name).toMatch(/kg\. Can carry artefacts, but cannot use most of them\.$/);
    expect(cardText('creature', 'Dwarf')).toMatch(/Can carry artefacts, but cannot use most of them\. The Magic Axe is an exception\.$/);
  });

  it('says which creatures cannot carry or use artefacts at all', () => {
    for (const name of ['Lion', 'Wolf', 'Unicorn']) expect(cardText('creature', name), name).toMatch(/\. Cannot carry or use artefacts\.$/);
  });

  it('says nothing of artefacts on a human or magic user', () => {
    for (const name of ['Hero', 'Man', 'Woman', 'Priest', 'Wizard', 'Thief']) expect(cardText('creature', name), name).not.toMatch(/artefact/);
  });

  it('agrees with the engine about every creature that has a carrying capacity', () => {
    for (const c of ALL_CREATURES.filter((x) => x.carry > 0)) {
      const carries = canCarry({ creatureId: c.id, status: 0, dragonKills: 0, treasure: [] } as unknown as PartyMember, 15);
      expect(/cannot use most/.test(cardText('creature', c.name)!), c.name).toBe(carries && !canUseArtifact(c.id, 15));
    }
  });

  it('says who gives the Elixir without an ambiguous pronoun', () => {
    expect(cardText('artifact', 'Elixir')).toBe('Any living member of your party may drink it, including an Ogre, Dwarf, Giant, Troll, Lion or Unicorn. Only a human or magic user can give it out: if an Ogre, Dwarf, Giant or Troll is holding it, pass it to a human or magic user first. Roll a die: 1, poison kills the drinker; 2–3, nothing happens; 4–6, +2 strength for good. Not during a fight. Used up.');
  });

  it('says the Talisman must be worn by a human or magic user', () => {
    expect(cardText('artifact', 'Talisman')).toMatch(/A human or magic user must wear it\.$/);
  });
});
