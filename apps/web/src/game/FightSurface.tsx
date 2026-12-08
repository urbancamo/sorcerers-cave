import { type DragEvent, useEffect, useRef, useState } from "react";
import { UnusedGearNote } from "./UnusedGearNote";
// ALL_CREATURES/ALL_TREASURES (not the base-only tables, SC-EXT-29): a kit-on party/stranger set
// can hold kit ids (14-21) the moment any fight begins — the base tables would crash before the
// surface renders anything.
import {
  ALL_CREATURES, ALL_TREASURES, legalActions, validatePlan, previewPlan, frontStrength, casterMP, strangerFS, strangerMP, gearOf,
  type GameState, type GameAction,
} from "@sorcerers-cave/engine";
import type { CardArt } from "../data/manifest";
import { FightCard, type CardKind } from "./FightCard";
import { FightHand } from "./FightHand";
import { memberLabels } from "./memberLabels";
import { emptyDraft, place, unplace, toMatches, freeMembers, type PlanDraft } from "./fightPlan";
import { holyWaterTargetName } from "./holyWaterLabel";
import { ConfirmButton } from "./ConfirmButton";
import { HelpButton } from "../manual/HelpButton";
import { fightGear } from './wielding';

// Extension kit blocking-confirm text (design US-21), verbatim — mirrors EncounterPanel.tsx's own
// copy of the same constant (selectors.ts offers useArtifact(19) as legal in BOTH the encounter
// AND fight phases, so this surface needs its own confirm-gated row too; review fix, Task 16).
const SCROLL_CONFIRM = "Destroys every enemy here save the magical — and curses the party.";

const DIR_NAME: Record<number, string> = { 1: "North", 2: "East", 3: "South", 4: "West", 5: "Up the stair", 6: "Down the stair" };
const REASON: Record<string, string> = {
  twoVsTwo: "Two against two isn't allowed — send two against one, or one against two.",
  backerNotCaster: "Only a Priest or Wizard may fight from the background.",
  backerNoFront: "Put a fighter in front for your caster to support.",
  // Bug fix 2026-08-09 (SC-EXT-40): the Magic Shield's own bearer may ALSO stand against either —
  // not to fight it, but to hold it off in a standoff (card text: "the spectre or demon is simply
  // ignored for that round").
  spectreNeedsMagic: "A Spectre can only be fought with magic or the Magic Sword — or held off with the Magic Shield.",
  // Extension kit (SC-EXT-21, design US-13): mirrors spectreNeedsMagic's wording for the Demon's own
  // magic-only gate (a caster, or a Magic Axe bearer — canAxeDemon, combatPlan.ts).
  demonNeedsMagic: "A Demon can only be fought with magic or the Magic Axe — or held off with the Magic Shield.",
  mustEngageAll: "Engage every stranger you can before rolling.",
  emptyPlan: "Set at least one fighter against a foe.",
};

const C_SPECTRE = 9;
const C_DEMON = 15; // extension kit (SC-EXT-21) — the Demon follows the Spectre's own magic-only/doom rules
const living = (s: GameState) => s.party.map((_, i) => i).filter((i) => { const m = s.party[i]!; return m.status === 0 || m.status === 1; });
// A Priest/Wizard is a caster by creature type — even when an active Eye of God has zeroed its power.
const isCaster = (s: GameState, i: number) => ALL_CREATURES[s.party[i]!.creatureId]!.mp > 0;
const kindOf = (s: GameState, i: number): CardKind => (isCaster(s, i) ? "caster" : "ally");

export function FightSurface({ state, dispatch, cards }: { state: GameState; dispatch: (a: GameAction) => void; cards: CardArt[] }) {
  const [draft, setDraft] = useState<PlanDraft>(emptyDraft());
  const [sel, setSel] = useState<number | null>(null); // tap-selected tray member
  const [retreatOpen, setRetreatOpen] = useState(false);
  const [zoom, setZoom] = useState<{ key: string; file: string; name: string } | null>(null); // per-matchup artefact zoom
  // Clear the pairing only when the line-up actually changed — a member fell or a foe was slain — so a
  // dead member never lingers and the player re-pairs after a casualty. A drawn round (nobody slain on
  // either side) leaves the composition untouched, so the fighters stay exactly where they were placed.
  const composition = state.party.map((m) => m.status).join(",") + "|" + state.strangers.join(",");
  const prevComposition = useRef(composition);
  // When the line-up changes (a foe slain / a member fell), last round's draft references indices that
  // no longer exist — so render from a fresh draft THIS pass (avoids a stale-index crash) and reset the
  // stored draft for subsequent renders. A drawn round leaves the composition (and the pairing) intact.
  const stale = prevComposition.current !== composition;
  useEffect(() => {
    if (prevComposition.current !== composition) { setDraft(emptyDraft()); setSel(null); setRetreatOpen(false); setZoom(null); }
    prevComposition.current = composition;
  }, [composition]);
  const draftNow = stale ? emptyDraft() : draft;
  if (state.phase !== "fight" || !state.fight || state.fight.rev) return null;   // a revised fight has its own surface (RevisedFightSurface)

  // Party-wide "#N" labels so duplicate classes are told apart on every card and in the casualty prompt.
  const labels = memberLabels(state.party);
  // Each member/stranger's copy-index among same-creatureId entries (by stable array order) → its own
  // card art, so two Men show different illustrations instead of both defaulting to the same fixed
  // image — and so the SAME stranger keeps the SAME picture it already showed on the chamber floor
  // (laneCards, projection.ts, uses this identical nth-occurrence rule over the same state.strangers
  // order). Mirrors PartyPanel.tsx's own `copyIdx` for the ally side.
  const copyIdxOf = (ids: readonly number[]): Map<number, number> => {
    const idx = new Map<number, number>(), tally = new Map<number, number>();
    ids.forEach((id, i) => { const k = tally.get(id) ?? 0; idx.set(i, k); tally.set(id, k + 1); });
    return idx;
  };
  const partyCopyIdx = copyIdxOf(state.party.map((m) => m.creatureId));
  const strangerCopyIdx = copyIdxOf(state.strangers);

  // Casualty choice takes over the surface until resolved.
  const pair = state.fight.casualtyQueue?.[0];
  if (pair) {
    return (
      <div className="scv-fight" data-testid="fight-surface">
        <h3 className="scv-fight-hd">Round {state.fight.round - 1} — who is lost? <HelpButton topics={["fight-who-falls"]} label="Help with casualties" /></h3>
        <p className="scv-fight-sub">Your front line was overcome. Choose which creature falls — a die decides (4–6 grants your choice).</p>
        <div className="scv-fight-row">
          {pair.map((idx) => (
            <button key={idx} className="scv-fight-btn" onClick={() => dispatch({ type: "chooseCasualty", idx })}>
              Let {labels[idx] ?? ALL_CREATURES[state.party[idx]!.creatureId]!.name} fall
            </button>
          ))}
        </div>
      </div>
    );
  }

  const livingIdx = living(state);
  const tray = freeMembers(draftNow, livingIdx);
  const matches = toMatches(draftNow);
  const valid = validatePlan(state, { matches });
  // How the round will actually be fought: the engine's strongest-combination for an out-numbered party
  // (so two foes ganging one fighter, and folded enemy magic, are shown before rolling).
  const preview = previewPlan(state, { matches });
  // Show the EFFECTIVE foe strength the resolver fights with: an active Eye of God zeroes a stranger's
  // magic (and only reduces the Sorcerer), so a stranger Wizard reads 2, not 7, while the Eye is held.
  // Includes whatever the stranger bears (Sword/Axe/Staff), exactly as the resolver counts it.
  const enemyStrOf = (si: number) => strangerFS(state, si) + strangerMP(state, si);
  const enemyMpOf = (si: number) => strangerMP(state, si);
  // Forced no-magic-vs-Spectre round (§Spectre): every remaining foe is an un-fightable Spectre and no one
  // wields magic, so the ONLY legal plan is the empty one. This is a property of the STATE, not the current
  // draft — derive it from an empty-plan check so a player who *tries* to place a fighter (and hits
  // spectreNeedsMagic) still gets the escape instead of a disabled button + dead-end message. Without this
  // the fight soft-locks: no legal placement, and round-1 retreat is not yet allowed (§Retreat).
  const forcedSpectre = livingIdx.length > 0 && state.strangers.length > 0 && validatePlan(state, { matches: [] }).ok;
  // Extension kit (SC-EXT-21, design US-13): the Demon follows the SAME forced-round/auto-slay rule
  // as the Spectre (`validatePlan`'s empty-plan branch already generalizes over both — MAGIC_ONLY_IDS,
  // combatPlan.ts) — this just names the doom banner/button correctly for whichever magic-only
  // foe(s) are actually present, instead of hardcoding "the Spectre" (a kit-off game never draws a
  // Demon, so this is inert/byte-identical there — always "the Spectre").
  const hasSpectre = forcedSpectre && state.strangers.includes(C_SPECTRE);
  const hasDemon = forcedSpectre && state.strangers.includes(C_DEMON);
  const doomFoeWord = hasSpectre && hasDemon ? "the Spectre and the Demon" : hasDemon ? "the Demon" : "the Spectre";
  // The round can be rolled when the plan is legal, or when it's a forced-Spectre round (fought empty,
  // ignoring any illegal placement). Suppress the pairing error in the forced case — the doom note explains.
  // The strangers' strategy owns the next decision (an external level answers outside the mutation): the engine refuses every
  // other action until it lands, so the controls wait too. The reactive game query re-renders this when the answer is committed.
  const deciding = state.fight?.pending?.by === "strangers";
  const canResolve = !deciding && (valid.ok || forcedSpectre);
  const resolveMatches = forcedSpectre ? [] : matches;
  const reason = valid.ok || forcedSpectre ? null : (REASON[valid.reason] ?? "That pairing isn't legal yet.");
  // The strongest member is automatically slain in a forced-Spectre round — name who falls so it isn't a mystery.
  const doomedIdx = forcedSpectre
    ? livingIdx.reduce((best, i) => (frontStrength(state.party[i]!, state) > frontStrength(state.party[best]!, state) ? i : best), livingIdx[0]!)
    : null;
  const retreats = legalActions(state).filter((a): a is Extract<GameAction, { type: "retreat" }> => a.type === "retreat");
  const artifacts = legalActions(state).filter((a): a is Extract<GameAction, { type: "useArtifact" }> => a.type === "useArtifact");

  const placeOn = (strangerIdx: number, role: "front" | "backer") => {
    if (sel === null) return;
    setDraft((d) => place(d, sel, strangerIdx, role));
    setSel(null);
  };
  // Drop: the dragged member rides in the dataTransfer (decoupled from the tap selection, so the first
  // drop and dragging an already-placed card both land the right member). Falls back to a tap selection.
  const dropOn = (e: DragEvent, strangerIdx: number, role: "front" | "backer") => {
    e.preventDefault();
    const raw = e.dataTransfer.getData("application/x-scv-member");
    const mi = raw !== "" ? Number(raw) : sel;
    if (mi === null || mi === undefined || Number.isNaN(mi)) return;
    setDraft((d) => place(d, mi, strangerIdx, role));
    setSel(null);
  };
  const memberStrength = (i: number, spectre: boolean) => (spectre && isCaster(state, i) ? casterMP(state.party[i]!, state) : frontStrength(state.party[i]!, state));

  // One row per engaged match (keyed by its primary foe). Pulled out so engaged and idle rows can be
  // rendered in a single list ordered by the foe's position — assigning a fighter must never reorder
  // the strangers top-to-bottom (a matched foe used to jump above still-idle foes).
  const renderMatch = (pm: typeof preview.matches[number]) => {
    const primary = pm.strangers[0]!;
    const spectre = pm.strangers.some((si) => state.strangers[si] === C_SPECTRE);
    const key = `m${primary}`;
    const showRelic = (r: { id: number; file: string; name: string }) => setZoom({ key, file: r.file, name: r.name });
    return (
      <div key={key} className="scv-match">
        <div className="scv-match-foes">
          {/* Mirrors the party row on the other side of the "vs": a behind slot for whichever foe is
              lending magic from the background (§395), then the front line — secondary (any foe the
              engine ganged on) before primary — so the whole match reads magic-user, secondary,
              primary here and primary, secondary, magic-user on the party's side. */}
          <div className="scv-match-line">
            <div className="scv-match-bg">
              <span className="scv-match-slotlbl">✦ behind</span>
              {pm.enemyBackers.length ? pm.enemyBackers.map((si) => (
                <FightCard key={`b${si}`} creatureId={state.strangers[si]!} kind="foe" strength={enemyMpOf(si)}
                           treasure={[...gearOf(state, si)]} cards={cards} state={state} variantIdx={strangerCopyIdx.get(si)} />
              )) : <span className="scv-match-hint">magic user</span>}
            </div>
            <div className="scv-match-front">
              {[...pm.strangers].reverse().map((si) => (
                <FightCard key={si} creatureId={state.strangers[si]!} kind="foe" strength={enemyStrOf(si)}
                           caption={state.strangers[si] === C_SPECTRE ? "magic only" : undefined}
                           treasure={[...gearOf(state, si)]} cards={cards} state={state} variantIdx={strangerCopyIdx.get(si)} />
              ))}
            </div>
          </div>
        </div>
        <div className="scv-match-vs"><span className="them">{pm.enemyStr}</span><span className="x">vs</span><span className="me">{pm.partyStr}</span></div>
        <div className="scv-match-party">
          <div className="scv-match-line">
            <div className="scv-match-front" data-testid={`front-${primary}`} role="button" tabIndex={0}
                 onClick={() => placeOn(primary, "front")} onKeyDown={(e) => { if (e.key === "Enter") placeOn(primary, "front"); }}
                 onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropOn(e, primary, "front")}>
              {[0, 1].map((slot) => {
                const i = pm.front[slot];
                return i !== undefined ? (
                  <FightCard key={slot} creatureId={state.party[i]!.creatureId} label={labels[i]} kind={kindOf(state, i)} strength={memberStrength(i, spectre)}
                             treasure={fightGear(state.party[i]!)} artifactsOnly cards={cards} state={state} draggable dragId={i} onRelicClick={showRelic}
                             onPick={() => setDraft((d) => unplace(d, i))} variantIdx={partyCopyIdx.get(i)} />
                ) : <span key={slot} className="scv-slot-empty">drop a fighter</span>;
              })}
            </div>
            <div className="scv-match-bg" data-testid={`bg-${primary}`} role="button" tabIndex={0}
                 onClick={() => placeOn(primary, "backer")} onKeyDown={(e) => { if (e.key === "Enter") placeOn(primary, "backer"); }}
                 onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropOn(e, primary, "backer")}>
              <span className="scv-match-slotlbl">✦ behind</span>
              {pm.backers.length ? pm.backers.map((i) => (
                <FightCard key={i} creatureId={state.party[i]!.creatureId} label={labels[i]} kind="caster" strength={casterMP(state.party[i]!, state)}
                           treasure={fightGear(state.party[i]!)} cards={cards} state={state} draggable dragId={i} onRelicClick={showRelic}
                           onPick={() => setDraft((d) => unplace(d, i))} variantIdx={partyCopyIdx.get(i)} />
              )) : <span className="scv-match-hint">magic user</span>}
            </div>
          </div>
          {pm.modifiers.length > 0 && (
            <div className="scv-match-mods" data-testid={`mods-${primary}`}>
              {pm.modifiers.map((mod, k) => (
                <span key={k} className={`scv-mod scv-mod-${mod.side}${mod.roll ? " is-roll" : ""}`} title={mod.roll ? "applied to the die roll" : "included in the strength"}>
                  {mod.label}{mod.value !== 0 ? ` ${mod.value > 0 ? "+" : "−"}${Math.abs(mod.value)}` : ""}
                </span>
              ))}
            </div>
          )}
        </div>
        {zoom?.key === key && (
          <div className="scv-match-zoom" role="button" tabIndex={0} title={zoom.name}
               onClick={() => setZoom(null)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") setZoom(null); }}>
            <img src={zoom.file} alt={zoom.name} />
            <span className="scv-match-zoom-cap">{zoom.name} — tap to close</span>
          </div>
        )}
      </div>
    );
  };

  // One row per still-unengaged foe — drop a fighter on it to take it on. Mirrors renderMatch's own
  // foes-side structure (behind slot + front line) so assigning the first fighter never reshapes the
  // row — an idle foe just starts with both slots empty/placeholder instead of filled.
  const renderIdle = (si: number) => (
    <div key={`i${si}`} className="scv-match scv-match-idle">
      <div className="scv-match-foes">
        <div className="scv-match-line">
          <div className="scv-match-bg">
            <span className="scv-match-slotlbl">✦ behind</span>
            <span className="scv-match-hint">magic user</span>
          </div>
          <div className="scv-match-front">
            <FightCard creatureId={state.strangers[si]!} kind="foe" strength={enemyStrOf(si)}
                       caption={state.strangers[si] === C_SPECTRE ? "magic only" : "unengaged"} dim treasure={[...gearOf(state, si)]} cards={cards} state={state}
                       variantIdx={strangerCopyIdx.get(si)} />
          </div>
        </div>
      </div>
      <div className="scv-match-vs"><span className="them">{enemyStrOf(si)}</span><span className="x">vs</span><span className="me">0</span></div>
      <div className="scv-match-party">
        <div className="scv-match-line">
          <div className="scv-match-front" data-testid={`front-${si}`} role="button" tabIndex={0}
               onClick={() => placeOn(si, "front")} onKeyDown={(e) => { if (e.key === "Enter") placeOn(si, "front"); }}
               onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropOn(e, si, "front")}>
            {[0, 1].map((slot) => <span key={slot} className="scv-slot-empty">drop a fighter</span>)}
          </div>
          <div className="scv-match-bg" data-testid={`bg-${si}`} role="button" tabIndex={0}
               onClick={() => placeOn(si, "backer")} onKeyDown={(e) => { if (e.key === "Enter") placeOn(si, "backer"); }}
               onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropOn(e, si, "backer")}>
            <span className="scv-match-slotlbl">✦ behind</span>
            <span className="scv-match-hint">magic user</span>
          </div>
        </div>
      </div>
    </div>
  );

  // Engaged and idle foes interleaved in their original top-to-bottom order (by stranger index), so a
  // foe keeps its place whether or not a fighter is assigned to it.
  const strangerRows = [
    ...preview.matches.map((pm) => ({ idx: pm.strangers[0]!, render: () => renderMatch(pm) })),
    ...preview.idle.map((si) => ({ idx: si, render: () => renderIdle(si) })),
  ].sort((a, b) => a.idx - b.idx);

  return (
    <div className="scv-fight" data-testid="fight-surface">
      <div className="scv-fight-top">
        <h3 className="scv-fight-hd">⚔ Fight · Round {state.fight.round} <HelpButton topics={["fight-overview", "fight-surprise", "fight-pairing", "fight-armed", "fight-retreat", "tip-armed"]} label="Help with fighting" /></h3>
        {state.fight.round === 1 && state.fight.surprise !== 0 && (
          <span className={`scv-fight-banner ${state.fight.surprise === 1 ? "good" : "bad"}`}>
            {state.fight.surprise === 1 ? "You took them by surprise — +1 this round" : "The strangers surprised you — +1 on their dice this round"}
          </span>
        )}
      </div>
      <UnusedGearNote state={state} />

      <div className="scv-fight-strangers">
        {/* Each battle reads left-to-right: the foe(s), the strength tally, the front line facing them,
            then a slot BEHIND the front line for a magic user (caster) to support from. Foes the engine
            ganged on (§395) appear in the same row when the party is out-numbered. Engaged and idle foes
            keep their original top-to-bottom order so assigning a fighter never reshuffles the list. */}
        {strangerRows.map((row) => row.render())}
      </div>

      <span className="scv-fight-cap">Your party — tap a fighter then a foe (or drag):</span>
      <FightHand testId="fight-tray">
        {tray.map((i) => (
          <FightCard key={i} testId={`tray-${i}`} creatureId={state.party[i]!.creatureId} label={labels[i]} kind={kindOf(state, i)} strength={frontStrength(state.party[i]!, state)}
                     treasure={fightGear(state.party[i]!)} cards={cards} state={state} draggable dragId={i} selected={sel === i}
                     onPick={() => setSel(sel === i ? null : i)} variantIdx={partyCopyIdx.get(i)} />
        ))}
      </FightHand>
      {tray.length === 0 && <span className="scv-fight-hint">all fighters assigned</span>}

      {deciding && <p className="scv-fight-reason scv-fight-deciding" role="status">The strangers are deciding…</p>}
      {!deciding && reason && <p className="scv-fight-reason">{reason}</p>}
      {forcedSpectre && doomedIdx !== null && (
        <p className="scv-fight-reason scv-fight-doom" data-testid="forced-spectre">
          No one can fight {doomFoeWord} and no magic remains — {labels[doomedIdx] ?? ALL_CREATURES[state.party[doomedIdx]!.creatureId]!.name},
          your strongest, will be slain this round (§{hasDemon ? "Demon" : "Spectre"}). Retreat if you can; otherwise you must face it.
        </p>
      )}

      <div className="scv-fight-actions">
        <button className="scv-fight-btn primary" disabled={!canResolve} onClick={() => dispatch({ type: "resolveRound", matches: resolveMatches })}>
          {forcedSpectre ? `Face ${doomFoeWord} — lose your strongest ☠` : "Roll the round ⚔"}
        </button>
        {!deciding && retreats.length > 0 && (
          <div className="scv-retreat">
            <button className="scv-fight-btn" onClick={() => setRetreatOpen((o) => !o)}>Retreat ▾</button>
            {retreatOpen && (
              <div className="scv-retreat-menu" data-testid="retreat-menu">
                {retreats.map((a) => (
                  <button key={a.dir} className="scv-fight-btn" onClick={() => dispatch(a)}>{DIR_NAME[a.dir]}</button>
                ))}
              </div>
            )}
          </div>
        )}
        <button className="scv-fight-btn ghost" onClick={() => { setDraft(emptyDraft()); setSel(null); }}>Reset</button>
        {!deciding && artifacts.map((a, i) => {
          // The Scroll (19, SC-EXT-25/design US-21) is a blocking-confirm action — same verbatim
          // popup as EncounterPanel's own row — never a one-click dispatch (review fix, Task 16:
          // selectors.ts legally offers it in the fight phase too, but this loop used to render it
          // as a plain button).
          if (a.artifact === 19) {
            return <ConfirmButton key={i} className="scv-fight-btn" label="Read the Scroll" confirmText={SCROLL_CONFIRM} onConfirm={() => dispatch(a)} />;
          }
          // Name the artefact and its target so each option is distinct — Lotus Dust (5) targets a
          // stranger, Holy Water (16) its own four-pool offset encoding (SC-EXT-24 —
          // holyWaterLabel.ts; a mid-fight DESTROY/WEAKEN target is `HW_STRANGER_BASE+i`, NOT a
          // party index — reading it as one crashes on `state.party[3000+i]`), Strength Potion (8)
          // a party member (§ artefacts).
          const nm = ALL_TREASURES[a.artifact]?.name ?? "artefact";
          const tgt = a.target === undefined ? null
            : a.artifact === 5 ? ALL_CREATURES[state.strangers[a.target]!]!.name
            : a.artifact === 16 ? holyWaterTargetName(state, a.target, (mi) => labels[mi] ?? ALL_CREATURES[state.party[mi]?.creatureId ?? -1]?.name ?? "?")
            : (labels[a.target] ?? ALL_CREATURES[state.party[a.target]!.creatureId]!.name);
          return (
            <button key={i} className="scv-fight-btn" onClick={() => dispatch(a)}>
              {tgt ? `${nm} → ${tgt}` : `Use ${nm}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}
