# Test Mode

Test Mode is a QA-only harness that lets a tester script the next area drawn (including any plain
chamber/tunnel shape, not just the special areas), a chamber's contents, or a forced reaction
outcome, then play the scenario out through the normal solo UI. Full spec: `docs/specs/engine-spec.md`
(§Test Mode, `SC-Test-1`..`SC-Test-13`).

It is gated behind the `TEST` role so it can never be reached from a real game:

- Sign in at `/login` with an account holding the `TEST` role (or `SYSTEM`); create one with
  `admin:seedUser` (see [`OPTIONS.md`](OPTIONS.md#admin-accounts-and-test-mode-access)).
- The **Testing** tab of the admin panel (`/admin`) starts a test game, restores a scenario by code, and browses the
  scenario games. Starting or restoring opens the normal game screen on that game, with the in-game Test Mode
  control panel. The main screen offers none of this.
- The check is server-side: `startTestGame` and `restoreTestScenario` (`convex/game.ts`) require the role
  (`convex/roles.ts`), and the in-game test actions only work on a game whose own `testMode` is true. Anonymous
  players have no roles, so they are always refused.

## Placing any area tile (2026-09-11)

The in-game Test Mode panel's "Next area — special" picker isn't limited to the ten rulebook
specials (Deep Pool, Viper Pit, …). It's grouped into two `<optgroup>`s:

- **Special areas** — the original ten.
- **Plain tiles** — one normal chamber, plus one tunnel per exit shape that actually exists in the
  deck (NE, NS, NW, EW, SW, NES, NEW, NSW, ESW, NESW, and the kit-only ES tunnel) — **and**, where
  the deck actually has one, a stair-up and/or stair-down printed variant of that same shape, e.g.
  "Tunnel ESW (stair up)", "Tunnel NESW (stairs up & down)". Only NW and the kit-only ES tunnel have
  no such variant — every NW/ES tile in the deck is plain.

Pick a direction and a tile, hit **"Queue next area"**, then move that way — the chosen tile is
placed and always connects, regardless of its printed orientation, exactly like a special. This is
the way to script, say, "the party is about to draw a dead-end NW tunnel," "the next room is a plain
chamber," or "the next tunnel has a stair up as well as its lateral exits" instead of only ever
landing on named specials. See `docs/specs/engine-spec.md` `SC-Test-8`/`SC-Test-9` for the full
mechanics.

## Repositioning and minimizing the panel (2026-09-11)

The Test Mode panel's title bar is a drag handle — grab it and move the pointer to reposition the
whole panel anywhere on screen (useful if it's covering something you need to see underneath, like
the 3D view's own card inspector in the same corner). The small button next to the title minimizes
the panel down to just its title bar; click it again to expand. Position and minimized state are
plain in-memory component state — they reset if you reload the page.

## Forcing dice — the Next Roll Selector (2026-09-11)

The panel's "Next reaction" buttons are now a **Next Roll Selector** toggle with three modes:

- **Next Reaction Roll** — unchanged: Friendly / Indifferent / Hostile buttons force the next
  reaction's OUTCOME directly, guaranteed regardless of which creature is leading (this is still the
  right choice if you need a specific outcome from a leader for whom it wouldn't normally be
  reachable, e.g. forcing "friendly" from a Dragon).
- **Next Single Die Roll** — pick a value 1-6 and queue it; the very next d6 rolled ANYWHERE in the
  engine (a combat round, a hazard, the Whirlpool crossing, the Chest, the Bell Rope, the Crypt, or
  even a reaction) uses that value instead of a real roll, then is consumed. A reaction that consumes
  it still bands the value through the leader's own thresholds — the same charisma/curse adjustment a
  genuine roll gets — so it may not produce the outcome you'd expect for every creature; use "Next
  Reaction Roll" instead when you need a guaranteed outcome.
- **All Die Rolls Until End Of Turn** — same as above, but the forced value applies to EVERY roll for
  the rest of the current turn, not just the next one. It clears automatically once the turn
  advances, or immediately via "Clear all overrides."

This is the tool for scripting anything that isn't a reaction — "the party's next fight round rolls
a 6," "the Whirlpool crossing always drags them down this turn," "the Chest always yields Gems."

## Choosing the Bell Rope's cards (2026-11-25)

A Bell Rope pull that stirs (a d6 of 4-6) draws two cards from the small-card pack. The Bell Rope area never
draws a chamber, so "Queue next chamber" cannot script it. Instead, pick **one or two** cards in the same
Strangers / Treasures / Hazards lists and press **Queue Bell Rope cards** (enabled only for one or two cards in
total). The next pull then **always draws those cards**, whatever the die says (a 1-3 is raised to 4, so the
puller never vanishes and the bell never merely tolls), resolved like a real draw (a Demon, the Crypt, an
Earthquake, a Quarrel, a Trap, ...), and the shuffled pack is not advanced. "Armed for the next Bell Rope pull"
shows what is queued; "Clear all overrides" removes it. Arm it once the party is standing on the Bell Rope: entering a
different area clears the strangers list, as it does for a queued chamber.

## Sealing the cave: emptying the area pack (2026-11-29)

**Empty the pack** sets aside every area card still in the pack ("Area pack: N left" shows how many), so there is
nothing left to explore and the cave seals: once the party is exploring, the screen shudders and cracks, a sealing card
is laid in every empty space an open doorway leads to, then the "The Cave Is Sealed" panel shows. It cannot be undone,
and the button is disabled once the pack is empty. To see it on a large map, restore a scenario with many tiles first
(below), then press it.

## Saving and restoring a scenario for a bug report (2026-09-11)

Once you've scripted a scenario (queued an override, drawn a specific creature, forced a reaction,
whatever reproduces the bug), you can hand it off as a four-letter code:

- **Save:** click **"Save scenario"** in the Test Mode panel (or the HUD's save icon — same
  mutation either way). The code-reveal modal that pops up also offers:
  - **View replay** — opens the read-only replay viewer for that code, to sanity-check the scenario
    before sharing it.
  - **Copy debug bundle** — copies the game's full `{ game, moves }` log as JSON to your clipboard.
    This is the most direct artifact to paste into a bug report or hand to an AI reader — it's the
    exact seed/picks/variants plus every action and event, not just a snapshot.
- **Restore:** in the admin Testing tab, enter a code under **"Restore a scenario"** (needs the `TEST` role). This works for ANY Test Mode game's code, not just ones
  you created — restoring **forks** it into a brand-new game you own, with its own new code, rather
  than resuming the original row. That's deliberate: you (or whoever you handed the code to) can
  replay and continue the same scenario as many times as needed without one attempt clobbering
  another's progress, and without ever mutating the original saved scenario.

Only a `testMode: true` game can be restored this way (a real player's game, or a multiplayer game,
is rejected) — see `docs/requirements/test-mode/2026-09-11-save-restore-test-scenario-plan.md` for
why that's the safe boundary, and `apps/web/convex/game.ts`'s `restoreTestScenario` mutation for the
implementation.

## Configuring access

Create an admin account with the `TEST` role (or `SYSTEM`) as described in
[`OPTIONS.md`](OPTIONS.md#admin-accounts-and-test-mode-access), for your local dev deployment and, separately, for
production (`--prod`). There is no secret and no `?test=` URL any more.
