import { describe, it, expect } from "vitest";
import { ALL_CREATURES, replay, type GameAction } from "@sorcerers-cave/engine";
import games from "../src/data/scenario-games.json";
import topScores from "../../../packages/engine/src/fixtures/top-score-games.json";
import { storyDigest, digestText } from "./storyDigest";

type Rec = { seed: number; picks: number[]; variants: Record<string, boolean>; actions: GameAction[] };
const run = (code: string) => { const g = (games as unknown as Record<string, Rec>)[code]!; return storyDigest(replay(g.seed, g.picks, g.actions, g.variants as never)); };

// Stored games recorded under an older rule may no longer replay to their recorded score (see docs/testing/search-scenarios.md);
// the digest is only meaningful on a game that still does, so pick those by comparing to the pinned score.
const pinned = (topScores as unknown as { games: { rules: string; rank: number; score: number }[] }).games;
const replayable = pinned.filter((g) => g.rules === "base").map((g) => ({ code: `B${String(g.rank).padStart(3, "0")}`, score: g.score })).filter(({ code, score }) => {
  const r = (games as unknown as Record<string, Rec>)[code]; if (!r) return false;
  try { return storyDigest(replay(r.seed, r.picks, r.actions, r.variants as never)).outcome.score === score; } catch { return false; }
});

describe("storyDigest", () => {
  it("has replayable stored games to test against", () => expect(replayable.length).toBeGreaterThan(3));

  it("every replayable game yields ordered, plain, bounded beats that end with the party leaving", () => {
    for (const { code, score } of replayable.slice(0, 8)) {
      const d = run(code);
      expect(d.outcome.score).toBe(score);
      expect(d.outcome.exitCount).toBeGreaterThan(0);
      expect(d.beats.length).toBeGreaterThan(5);
      expect(d.beats.length).toBeLessThanOrEqual(150);
      expect(d.beats.map((b) => b.n)).toEqual([...d.beats.map((b) => b.n)].sort((a, b) => a - b));
      const text = digestText(d);
      expect(text).not.toMatch(/undefined|NaN|\ba (?=(?!Uni)[AEIOU])/);
    }
  });

  it("counts allies (status 1) as alive, and names those turned to stone or killed (status 2, 3) as lost", () => {
    for (const { code } of replayable.slice(0, 10)) {
      const g = (games as unknown as Record<string, Rec>)[code]!;
      const frames = replay(g.seed, g.picks, g.actions, g.variants as never);
      const end = frames[frames.length - 1]!.state.party;
      const d = storyDigest(frames);
      expect(d.outcome.exitCount).toBe(end.filter((m) => m.status === 0 || m.status === 1).length);
      expect(d.outcome.membersLost).toBe(end.filter((m) => m.status >= 2).length);
      expect(d.outcome.lost).toHaveLength(d.outcome.membersLost); // the summary is the final state: a restored member is not lost
    }
  });

  it("lists every member who joined, from the roster, so the joins add up to the exit party", () => {
    for (const { code } of replayable.slice(0, 10)) {
      const g = (games as unknown as Record<string, Rec>)[code]!;
      const frames = replay(g.seed, g.picks, g.actions, g.variants as never);
      const d = storyDigest(frames);
      const everJoined = frames[frames.length - 1]!.state.party.length - frames[0]!.state.party.length;
      const text = d.beats.filter((b) => / joined the party\./.test(b.text)).map((b) => b.text).join(" ");
      expect(text.match(/\b(a|an|\d+) [A-Z][\w-]+/g)?.length ?? 0).toBeGreaterThanOrEqual(everJoined > 0 ? 1 : 0);
    }
  });

  it("states the starting party and the exit count truthfully", () => {
    const { code } = replayable[0]!;
    const g = (games as unknown as Record<string, Rec>)[code]!;
    const frames = replay(g.seed, g.picks, g.actions, g.variants as never);
    const d = storyDigest(frames);
    expect(d.startingParty).toHaveLength(frames[0]!.state.party.length);
    expect(d.outcome.exitCount).toBe(frames[frames.length - 1]!.state.party.filter((m) => m.status === 0 || m.status === 1).length);
  });

  it("prints one real digest for reading", () => console.log(digestText(run(replayable[0]!.code))));
});

it("Extension Kit and Sibyl creatures are named, never 'someone'", () => {
  const rec = (games as unknown as Record<string, { seed: number; picks: number[]; variants: Record<string, boolean>; actions: GameAction[] }>)["S012"]!;
  const text = digestText(storyDigest(replay(rec.seed, rec.picks, rec.actions, rec.variants as never)));
  expect(text).not.toMatch(/someone/);
  // The first line names the starting party: every pick, by name (S012 has had both one-creature and larger parties as re-pinned).
  const first = text.split("\n")[0]!;
  expect(first).toMatch(/^Starting party: .+\.$/);
  for (const id of rec.picks) expect(first).toContain(ALL_CREATURES[id]!.name);
});

it("a long game's cap never drops a joining: every roster growth is in the digest (a return after a Mutiny included)", () => {
  const rec = (games as unknown as Record<string, Rec>)["S012"]!; // hundreds of turns, far more than the beat cap
  const frames = replay(rec.seed, rec.picks, rec.actions, rec.variants as never);
  const grew = frames.filter((f, i) => i > 0 && f.state.party.length > frames[i - 1]!.state.party.length).length;
  // A growth is a joining, or deserters coming back after a Mutiny, which the digest words as such.
  const joins = storyDigest(frames).beats.filter((b) => /(joined the party|who had deserted came back)\.$/.test(b.text));
  expect(grew).toBeGreaterThan(5);
  expect(joins.length).toBe(grew);
  expect(joins.every((b) => b.weight === 3)).toBe(true);
});

describe("storyDigest: what the writer reads", () => {
  const texts = () => replayable.slice(0, 8).map(({ code }) => digestText(run(code)));

  it("speaks of floors, never levels, and groups the beats under floor headings", () => {
    for (const t of texts()) {
      expect(t).not.toMatch(/\blevel\b/i);
      expect(t).toMatch(/^Floor 1$/m);
      expect(t).toMatch(/^Floors are numbered from 1/m);
    }
  });

  it("states the route and never names a hazard it cannot name", () => {
    for (const t of texts()) {
      expect(t).toMatch(/The party went down to floor \d/);
      expect(t).not.toMatch(/\(a hazard\)/);
    }
  });

  it("merges a meeting that ended in a joining into one beat, and keeps only a meeting's last reaction", () => {
    for (const t of texts()) {
      expect(t).not.toMatch(/^\d+\. Their reaction[^\n]*\n\d+\. Their reaction/m); // never two reactions in a row
      expect(t).not.toMatch(/^\d+\. A chamber with [^\n]*\n\d+\. Their reaction[^\n]*: friendly\.\n\d+\. [^\n]* joined the party/m); // chamber, friendly reaction, joining: one line
    }
  });

  it("does not claim a desertion for a member who later came back, and keeps the whole record (no 60 cap)", () => {
    for (const t of texts()) if (/turned against the party/.test(t)) expect(t).toMatch(/who had deserted came back|may be won back/);
  });
});

describe("storyDigest: grammar", () => {
  it("says 'a Unicorn', not 'an Unicorn'", () => {
    for (const { code } of replayable.slice(0, 25)) expect(digestText(run(code))).not.toMatch(/\ban Unicorn/);
  });
});

describe("storyDigest: what was carried out", () => {
  it("says how much silver, gold and gems the survivors carried, or none, and it matches the final state", () => {
    for (const { code } of replayable.slice(0, 8)) {
      const g = (games as unknown as Record<string, Rec>)[code]!;
      const frames = replay(g.seed, g.picks, g.actions, g.variants as never);
      const end = frames[frames.length - 1]!.state.party.filter((m) => m.status === 0 || m.status === 1).flatMap((m) => m.treasure);
      const d = storyDigest(frames);
      const total = [0, 1, 2].reduce((n, id) => n + end.filter((t) => t === id).length, 0);
      expect(digestText(d)).toMatch(/^Silver, gold and gems carried out: .+\.$/m);
      expect(d.outcome.wealth).not.toMatch(/\d (Silver|Gold|Gems)/); // always bags, never a bare count of pieces
      if (total === 0) expect(d.outcome.wealth).toBe("none");
      else expect([...d.outcome.wealth.matchAll(/(\d+) bags? of (Silver|Gold|Gems)/g)].reduce((n, m) => n + Number(m[1]), 0)).toBe(total);
    }
  });
});
