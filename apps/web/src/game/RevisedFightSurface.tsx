import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { UnusedGearNote } from "./UnusedGearNote";
// ALL_CREATURES/ALL_TREASURES (SC-EXT-29): a kit id or a Ghoul can stand in any fight.
import {
  ALL_CREATURES, ALL_TREASURES, isCaster, legalActions, fightView, freeOf, matchStrength, partyContribution, matchModifiers, fightTotal, legalMoves, legalPairs, deployViolation, engageViolation, engageMovesViolation, redeployViolation, unfightableMagicOnly,
  type GameState, type GameAction, type UnitView, type MatchChip,
} from "@sorcerers-cave/engine";
import type { CardArt } from "../data/manifest";
import { FightCard } from "./FightCard";
import { ConfirmButton } from "./ConfirmButton";
import { PartyList, type PartyRowFight } from "./shell/PartyList";
import { viewParty } from "../view/viewParty";
import type { ViewPartyMember } from "../view/cave3d";
import { MatchChips } from "./MatchChips";
import { memberLabels } from "./memberLabels";
import { HelpButton } from "../manual/HelpButton";
import { fightGear } from './wielding';

// Peter's revised fighting rules (variants.combatRevision, engine spec SC-9.7-*): a fight is a series of rounds, each a few decisions —
// the Scroll (attacker), the defender's front line, the attacker's pairings, then either side's extra creatures — and the matches are
// fought at the end. This surface asks the party for whichever of them the engine is waiting on.

const DIR_NAME: Record<number, string> = { 1: "North", 2: "East", 3: "South", 4: "West", 5: "Up the stair", 6: "Down the stair" };

type Move = { creature: number; match: number; back: boolean };
type Pair = { party: number; stranger: number };
// Where a spare creature has been put: into a match that stands (`mi`), or beside the pairing on this foe (`foe`; that pairing's match does not exist
// until the round is rolled, so it is named by its foe and numbered when the action is sent).
type Placement = { creature: number; back: boolean; mi?: number; foe?: number };
type Retreat = Extract<GameAction, { type: "retreat" }>;

export function RevisedFightSurface({ state, dispatch, cards, onMember, inventory, listHidden }: { state: GameState; dispatch: (a: GameAction) => void; cards: CardArt[]; onMember?: (m: ViewPartyMember) => void; inventory?: ReactNode; listHidden?: boolean }) {
  const fight = state.fight, rev = fight?.rev;
  const [refusal, setRefusal] = useState<string | null>(null);   // why the last placement was refused, in the player's words
  const [picked, setPicked] = useState<number | null>(null);   // a party creature tapped, waiting for its foe
  const [chosen, setChosen] = useState<number[]>([]);          // deploy: the creatures to stand in front
  const [sel, setSel] = useState<number[]>([]);                // deploy: creatures selected in the list, waiting to be moved to the front line as one
  const [pairs, setPairs] = useState<Pair[]>([]);              // engage: the pairings so far
  const [placed, setPlaced] = useState<Placement[] | null>(null);   // the spares placed so far (tentative until the round is rolled); null = untouched, so the obvious placement stands
  const [retreatOpen, setRetreatOpen] = useState(false);
  const [restored, setRestored] = useState(false);          // the battle view popping back in after a cancelled retreat

  // A new decision (or a changed line-up) starts from a clean slate, so no choice made for the last one lingers.
  const key = fight ? `${fight.round}|${fight.pending?.kind ?? ""}|${fight.pending?.by ?? ""}|${state.party.map((m) => m.status).join("")}|${state.strangers.join(",")}` : "";
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) { setPicked(null); setChosen([]); setSel([]); setPairs([]); setPlaced(null); setRetreatOpen(false); setRestored(false); lastKey.current = key; }
  }, [key]);
  const stale = lastKey.current !== key;   // render this pass from a clean slate, before the effect has run

  // The Ghouls are identical and carry nothing, so when every free creature of the party can be paired and a Ghoul is left for each,
  // WHICH Ghoul it faces changes nothing: the pairing is made for the party instead of asking. (Short of Ghouls, who faces one is a real choice.)
  const autoPairs: Pair[] | null = (() => {
    if (state.phase !== "fight" || !fight?.ghouls || !rev || fight.pending?.by !== "party" || fight.pending.kind !== "engage" || fight.casualtyQueue?.length) return null;
    const fronts = rev.deployed.strangers.filter((x) => !rev.matches.some((m) => m.sf.includes(x) || m.sb.includes(x)));
    const mine = freeOf(state, "party");
    if (!mine.length || mine.length > fronts.length) return null;
    const out: Pair[] = [], used = new Set<number>();
    for (const a of mine) {
      const foe = fronts.find((x) => !used.has(x) && legalPairs(state, "party").some((q) => q.party === a && q.stranger === x));
      if (foe === undefined) return null;
      used.add(foe); out.push({ party: a, stranger: foe });
    }
    return engageViolation(state, "party", out) === null ? out : null;
  })();
  // The Ghouls are announced before anything is rolled; the pairing waits until the player has faced them. `sent` makes the pairing go out once
  // per decision — React's StrictMode runs an effect twice in development, and a second copy would be refused (its creatures already engaged).
  const [seen, setSeen] = useState(false);
  const hasGhouls = !!fight?.ghouls;
  useEffect(() => { if (!hasGhouls) setSeen(false); }, [hasGhouls]);
  const introDue = hasGhouls && fight!.round === 1 && !seen;
  const sent = useRef("");
  useEffect(() => {
    if (!autoPairs || introDue || sent.current === key) return;
    sent.current = key;
    dispatch({ type: "engage", pairs: autoPairs });
  }, [key, autoPairs !== null, introDue]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Where the rules leave the party no choice, it is not asked (Peter's 2026-10-21 impressions, R1). A defending party that must stand every
  // free creature in the front line is deployed at once; the round is still not rolled for it — the strangers pair up and the party is shown
  // their line before any die falls.
  const forcedDeploy: number[] | null = (() => {
    if (state.phase !== "fight" || !fight || !rev || fight.pending?.by !== "party" || fight.pending.kind !== "deploy" || fight.casualtyQueue?.length) return null;
    const all = freeOf(state, "party");
    return all.length > 0 && fight.pending.min >= all.length && deployViolation(state, "party", all) === null ? all : null;
  })();
  const sentDeploy = useRef("");
  useEffect(() => {
    if (!forcedDeploy || introDue || sentDeploy.current === key) return;
    sentDeploy.current = key;
    dispatch({ type: "deploy", creatures: forcedDeploy });
  }, [key, forcedDeploy !== null, introDue]);   // eslint-disable-line react-hooks/exhaustive-deps
  // An attacking party whose every fighter has exactly one possible foe (none wanted twice) has one legal pairing: it is laid out ready,
  // so the player has only to roll. (Not sent on its own: the player still gets to see the lines before the dice.)
  const forcedPairs: Pair[] | null = (() => {
    if (autoPairs || state.phase !== "fight" || !fight || !rev || fight.pending?.by !== "party" || fight.pending.kind !== "engage" || fight.casualtyQueue?.length) return null;
    const lp = legalPairs(state, "party");
    if (!lp.length || new Set(lp.map((q) => q.party)).size !== lp.length || new Set(lp.map((q) => q.stranger)).size !== lp.length) return null;
    const out = lp.map((q) => ({ party: q.party, stranger: q.stranger }));
    return engageViolation(state, "party", out) === null ? out : null;
  })();

  if (state.phase !== "fight" || !fight || !rev) return null;

  const labels = memberLabels(state.party);
  const view = fightView(state);
  const partyUnits = new Map<number, UnitView>(view.party.map((u) => [u.index, u]));
  const strangerUnits = new Map<number, UnitView>(view.strangers.map((u) => [u.index, u]));
  const copyIdx = (ids: readonly number[]): Map<number, number> => {
    const out = new Map<number, number>(), tally = new Map<number, number>();
    ids.forEach((id, i) => { const k = tally.get(id) ?? 0; out.set(i, k); tally.set(id, k + 1); });
    return out;
  };
  const partyCopy = copyIdx(state.party.map((m) => m.creatureId)), strangerCopy = copyIdx(state.strangers);
  const partyCard = (i: number, extra: { onPick?: () => void; selected?: boolean; testId?: string; dim?: boolean; caption?: string; draggable?: boolean; dragId?: number; strength?: number } = {}) => (
    <FightCard key={`p${i}`} creatureId={state.party[i]!.creatureId} label={labels[i]} kind={partyUnits.get(i)?.caster ? "caster" : "ally"}
               strength={extra.strength ?? partyUnits.get(i)?.strength ?? 0} treasure={fightGear(state.party[i]!)} cards={cards} state={state} variantIdx={partyCopy.get(i)} {...extra} />
  );
  const strangerCard = (s: number, extra: { onPick?: () => void; selected?: boolean; testId?: string; dim?: boolean; caption?: string; strength?: number } = {}) => (
    <FightCard key={`s${s}`} creatureId={state.strangers[s]!} kind="foe" strength={extra.strength ?? strangerUnits.get(s)?.strength ?? 0}
               treasure={[...(fight.gear?.[s] ?? [])]} cards={cards} state={state} variantIdx={strangerCopy.get(s)} {...extra} />
  );

  // Casualty choice takes over the surface until resolved (same rule as the battle plan: a die decides, 4-6 grants the choice).
  const pair = fight.casualtyQueue?.[0];
  if (pair) {
    return (
      <div className="scv-fight" data-testid="rev-fight">
        <h3 className="scv-fight-hd">Who is lost? <HelpButton topics={["fight-who-falls"]} label="Help with casualties" /></h3>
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

  const pending = fight.pending;
  const mine = pending?.by === "party" ? pending : null;
  const deciding = pending?.by === "strangers";
  const free = freeOf(state, "party");
  const deployedFoes = rev.deployed.strangers.filter((s) => !rev.matches.some((m) => m.sf.includes(s)));
  const inPairs = (list: Pair[]) => new Set(list.map((p) => p.party));
  // The Ghouls' pairing is made for the party: show it as soon as the Ghouls have been faced (and so while the round is rolled).
  const usedPairs = stale ? [] : autoPairs && !introDue ? autoPairs : forcedPairs && pairs.length === 0 ? forcedPairs : pairs, usedChosen = stale ? [] : chosen, usedSel = stale ? [] : sel;
  // Placements aimed at a pairing that has since been taken back fall away with it.
  // A creature the player stood in the front line that the attacker did not pair (the strangers engage one-to-one) is a spare, and it has only
  // one place worth going: when the rules leave it exactly one, it is already put there, so choosing it for the front line means it fights.
  // (Any placement can be undone; the player's own changes replace this.)
  const obvious: Placement[] = (() => {
    if (stale || mine?.kind !== "redeploy") return [];
    const all = legalMoves(state, "party"), out: Placement[] = [];
    for (const c of rev.deployed.party) {
      const opts = all.filter((m) => m.creature === c);
      if (opts.length !== 1) continue;
      const next = [...out, { creature: c, back: opts[0]!.back, mi: opts[0]!.match }];
      if (redeployViolation(state, "party", next.map((x) => ({ creature: x.creature, match: x.mi!, back: x.back }))) === null) out.push(next[next.length - 1]!);
    }
    return out;
  })();
  const usedPlaced = stale ? [] : (placed ?? obvious).filter((x) => x.foe === undefined || usedPairs.some((p) => p.stranger === x.foe));
  // A pairing's match is numbered after the matches that already stand, in the order the pairs are sent.
  const toMoves = (list: Placement[]): Move[] => list.map((x) => ({ creature: x.creature, back: x.back, match: x.mi ?? rev.matches.length + usedPairs.findIndex((p) => p.stranger === x.foe) }));
  const usedMoves = toMoves(usedPlaced);

  // --- the decisions ------------------------------------------------------------------------------------------------------------
  const tapFree = (i: number): void => {
    if (mine?.kind === "deploy") {
      // A creature already standing in front is taken back; one in the list is selected (or unselected), to be moved with the rest.
      if (usedChosen.includes(i)) setChosen(usedChosen.filter((x) => x !== i));
      else setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));
    }
    else if (mine?.kind === "engage" && !inPairs(usedPairs).has(i)) setPicked(picked === i ? null : i);
  };
  // Drop on the front line: only a free creature, and only once.
  // The payload may name several creatures ("0,2"): dragging one of a selection carries the whole selection.
  const dropFront = (raw: string): void => {
    const ids = raw.split(",").filter((x) => x !== "").map(Number).filter((i) => !Number.isNaN(i) && free.includes(i) && !usedChosen.includes(i));
    if (ids.length) { setChosen([...usedChosen, ...ids]); setSel([]); }
  };
  // Clicking the front line moves everything selected in the list there in one action.
  const frontSelected = (): void => { if (sel.length) dropFront(sel.join(",")); };
  const listDrag = (i: number, e: DragEvent): void => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-scv-member", mine?.kind === "deploy" && sel.includes(i) ? sel.join(",") : String(i));
  };
  // Pair a creature (picked, or dragged) with a foe; on a foe that already has its pairing, the creature joins it as a spare instead.
  const tapFoe = (s: number, dragged?: string): void => {
    if (mine?.kind !== "engage") return;
    const raw = dragged ?? "", c = raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : picked;
    if (c === null || inPairs(usedPairs).has(c)) return;
    if (usedPairs.some((p) => p.stranger === s)) { placeAt({ foe: s }, false, String(c)); return; }
    if (!legalPairs(state, "party").some((p) => p.party === c && p.stranger === s)) return;
    setPairs([...usedPairs.filter((p) => p.stranger !== s), { party: c, stranger: s }]);
    setPlaced(usedPlaced.filter((x) => x.creature !== c));
    setPicked(null);
  };
  // Pairing and placing are one session (Peter, 25-OCT-2026): nothing is sent until the round is rolled, and then it is judged as a whole.
  const engageBad = mine?.kind === "engage" ? engageMovesViolation(state, usedPairs, usedMoves) : "";
  const deployBad = mine?.kind === "deploy" ? deployViolation(state, "party", usedChosen) : "";
  const allMoves = mine?.kind === "redeploy" ? legalMoves(state, "party") : [];
  const redeployBad = mine?.kind === "redeploy" ? redeployViolation(state, "party", usedMoves) : "";
  // Placing a spare (by tapping a slot after picking it, or by dragging it there): kept only if the engine would allow the whole arrangement
  // so far. While pairing, "so far" may still be short of pairing everyone, which the roll button checks.
  const placementBad = (next: Placement[]): string | null =>
    mine?.kind === "engage" ? engageMovesViolation(state, usedPairs, toMoves(next), true) : redeployViolation(state, "party", toMoves(next));
  const placeAt = (to: { mi?: number; foe?: number }, back: boolean, dragged?: string): void => {
    const raw = dragged ?? "";
    const c = raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : picked;
    setPicked(null);
    if (c === null || inPairs(usedPairs).has(c)) return;
    // A foe nobody is paired with has no front line yet, so nothing there to stand behind (a drop is refused, with the reason).
    const unpaired = to.foe !== undefined && !usedPairs.some((p) => p.stranger === to.foe);
    const next = [...usedPlaced.filter((x) => x.creature !== c), { creature: c, back, ...to }];
    if (!unpaired && placementBad(next) === null) { setPlaced(next); setRefusal(null); return; }
    setRefusal(refusalReason(c, to, back));
  };
  // The engine's reason for a refused placement is for logs ("creature 3 cannot back match 0"); say it the way a player thinks of it.
  const refusalReason = (c: number, to: { mi?: number; foe?: number }, back: boolean): string => {
    const others = usedPlaced.filter((x) => x.creature !== c);
    const inFront = to.mi !== undefined
      ? (rev.matches[to.mi]?.pf.length ?? 0) + others.filter((x) => x.mi === to.mi && !x.back).length
      : (usedPairs.some((p) => p.stranger === to.foe) ? 1 : 0) + others.filter((x) => x.foe === to.foe && !x.back).length;
    if (back) {
      if (!isCaster(state.party[c]!)) return "Only a magic user can stand in the background.";
      if (inFront === 0) return "There are no frontline fighters there to support — a magic user needs a fighter in front of it.";
    } else if (inFront >= 2) return "That match already has two fighters in front.";
    return "That creature cannot go there — a Spectre or Demon can only be faced by a magic user, or a fighter with a magic weapon.";
  };
  const placing = mine?.kind === "redeploy" || mine?.kind === "engage";
  const slotProps = (mi: number, back: boolean, tid: string) => !placing ? {} : {
    "data-testid": tid, role: "button", tabIndex: 0,
    onClick: () => placeAt({ mi }, back),
    onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter") placeAt({ mi }, back); },
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDrop: (e: DragEvent) => { e.preventDefault(); placeAt({ mi }, back, e.dataTransfer.getData("application/x-scv-member")); },
  };
  const addedTo = (mi: number, back: boolean) => usedPlaced.filter((x) => x.mi === mi && x.back === back).map((x) => x.creature);
  const addedToFoe = (s: number, back: boolean) => usedPlaced.filter((x) => x.foe === s && x.back === back).map((x) => x.creature);
  const takeBack = (c: number) => { setRefusal(null); setPlaced(usedPlaced.filter((x) => x.creature !== c)); };

  const retreats = legalActions(state).filter((a): a is Retreat => a.type === "retreat");
  const strangerNames = (ss: readonly number[]) => ss.map((s) => ALL_CREATURES[state.strangers[s]!]!.name).join(" + ");

  const bonus = view.partyDieBonus;
  const inMatch = new Set(rev.matches.flatMap((m) => [...m.pf, ...m.pb]));
  const foeInMatch = new Set(rev.matches.flatMap((m) => [...m.sf, ...m.sb]));
  // The party's own front line (when it defends) that no match has taken up yet, and no placement has sent into one.
  const spares = rev.attacker === "strangers" ? rev.deployed.party.filter((i) => !inMatch.has(i) && !usedMoves.some((x) => x.creature === i)) : [];
  const idleFoes = view.strangers.map((u) => u.index).filter((s) => !foeInMatch.has(s));

  // Rows run strongest-leader first (top), and within a row the leader stands right-most, beside the "vs": the leader is the stranger of
  // highest leaderPri, ties to the first drawn (SC-8.2-1) — the one the whole group reacts as.
  const leadRank = (ss: readonly number[]): number => Math.max(...ss.map((x) => ALL_CREATURES[state.strangers[x]!]?.leaderPri ?? 0));
  const leaderFirst = (ss: readonly number[]): number[] => [...ss].sort((a, b) =>
    (ALL_CREATURES[state.strangers[b]!]?.leaderPri ?? 0) - (ALL_CREATURES[state.strangers[a]!]?.leaderPri ?? 0) || a - b);
  // What is added to a side's die in this match (surprise, the Ring, curses). It is fight-wide, so a badge counts it once: on the side's lead
  // card and in the tally between the sides, which then show the strength that will actually be rolled against.
  const dieBonus = (chips: MatchChip[], side: "party" | "strangers"): number => chips.filter((c) => c.roll && c.side === side).reduce((n, c) => n + c.value, 0);
  // A side with no strength gets nothing from its die or any bonus on it (a Spectre's attack blocked by the Magic Shield).
  const tally = (strength: number, chips: MatchChip[], side: "party" | "strangers"): number => fightTotal(strength, 0, dieBonus(chips, side));
  const renderMatch = (m: typeof rev.matches[number], mi: number) => {
    // the match as it will stand once the placements being made are confirmed: the tally and the chips both count them
    const aug = { ...m, pf: [...m.pf, ...addedTo(mi, false)], pb: [...m.pb, ...addedTo(mi, true)] };
    const total = matchStrength(state, aug), bd = matchModifiers(state, aug);
    return (

          <div key={`m${mi}`} className="scv-match">
            <div className="scv-match-foes">
              <div className="scv-match-line">
                <div className="scv-match-bg">
                  <span className="scv-match-slotlbl">✦ behind</span>
                  {m.sb.map((s) => strangerCard(s))}
                </div>
                <div className="scv-match-front">{leaderFirst(m.sf).reverse().map((s) => strangerCard(s, s === leaderFirst(m.sf)[0] ? { strength: (strangerUnits.get(s)?.strength ?? 0) + dieBonus(bd.chips, "strangers") } : {}))}</div>
              </div>
              <MatchChips chips={bd.chips} side="strangers" testId={`rev-mods-foe-${mi}`} />
            </div>
            <div className="scv-match-vs">
              <span className="them">{tally(total.strangers, bd.chips, "strangers")}</span><span className="x">vs</span><span className="me">{tally(total.party, bd.chips, "party")}</span>
            </div>
            <div className="scv-match-party">
              <div className="scv-match-line">
                <div className="scv-match-front" {...slotProps(mi, false, `rev-mfront-${mi}`)}>
                  {m.pf.map((i, k) => partyCard(i, { strength: partyContribution(state, m, i, false) + (k === 0 ? dieBonus(bd.chips, "party") : 0) }))}
                  {addedTo(mi, false).map((i) => partyCard(i, { testId: `rev-join-${i}`, caption: "joining — tap to undo", onPick: () => takeBack(i) }))}
                  {/* The front holds two positions, as in the battle plan: empty ones only fill it out, so a second fighter never widens the row. */}
                  {placing && Array.from({ length: Math.max(0, 2 - m.pf.length - addedTo(mi, false).length) }, (_, k) => (
                    <span key={`e${k}`} className="scv-slot-empty">drop a creature</span>
                  ))}
                </div>
                <div className="scv-match-bg" {...slotProps(mi, true, `rev-mback-${mi}`)}>
                  <span className="scv-match-slotlbl">✦ behind</span>
                  {[...m.pb, ...addedTo(mi, true)].map((i) => partyCard(i, m.pb.includes(i) ? { strength: partyContribution(state, m, i, true) } : { testId: `rev-join-${i}`, caption: "joining — tap to undo", onPick: () => takeBack(i) }))}
                  {m.pb.length + addedTo(mi, true).length === 0 && <span className="scv-match-hint">magic user</span>}
                </div>
              </div>
              <MatchChips chips={bd.chips} side="party" testId={`rev-mods-party-${mi}`} />
            </div>
          </div>
    );
  };
  const renderIdle = (s: number) => {

          const front = deployedFoes.includes(s);
          const paired = usedPairs.find((p) => p.stranger === s);
          const target = mine?.kind === "engage" && front && !autoPairs;
          // a pairing under way is a match of its own: the tally and the chips count the fighter and the foe it will face
          const pm = { pf: paired ? [paired.party, ...addedToFoe(s, false)] : [], pb: paired ? addedToFoe(s, true) : [], sf: [s], sb: [] };
          const total = matchStrength(state, pm);
          const chips = matchModifiers(state, pm).chips.filter((c) => paired || c.side !== "party");
          return (
            <div key={`i${s}`} className={`scv-match${paired ? "" : " scv-match-idle"}`} data-testid={`rev-row-${s}`}>
              <div className="scv-match-foes">
                <div className="scv-match-line">
                  <div className="scv-match-bg">
                    <span className="scv-match-slotlbl">✦ behind</span>
                  </div>
                  <div className="scv-match-front">
                    {strangerCard(s, {
                      testId: `rev-foe-${s}`, dim: !front && !paired, strength: (strangerUnits.get(s)?.strength ?? 0) + dieBonus(chips, "strangers"),
                      caption: front ? "in front" : rev.deployed.strangers.length ? "held back" : undefined,
                      onPick: target ? () => tapFoe(s) : undefined,
                    })}
                  </div>
                </div>
                <MatchChips chips={chips} side="strangers" testId={`rev-mods-foe-${s}`} />
              </div>
              <div className="scv-match-vs">
                <span className="them">{tally(total.strangers, chips, "strangers")}</span><span className="x">vs</span>
                <span className="me">{tally(total.party, chips, "party")}</span>
              </div>
              <div className="scv-match-party">
                <div className="scv-match-line">
                  <div className="scv-match-front" data-testid={`rev-slot-${s}`} role={target ? "button" : undefined} tabIndex={target ? 0 : undefined}
                       onClick={target ? () => (paired && picked === null ? setPairs(usedPairs.filter((p) => p !== paired)) : tapFoe(s)) : undefined}
                       onKeyDown={target ? (e) => { if (e.key === "Enter") tapFoe(s); } : undefined}
                       onDragOver={target ? (e) => e.preventDefault() : undefined}
                       onDrop={target ? (e) => { e.preventDefault(); tapFoe(s, e.dataTransfer.getData("application/x-scv-member")); } : undefined}>
                    {paired && partyCard(paired.party, { caption: "tap to take back", strength: partyContribution(state, pm, paired.party, false) + dieBonus(chips, "party") })}
                    {paired && addedToFoe(s, false).map((i) => partyCard(i, { testId: `rev-join-${i}`, caption: "joining — tap to undo", onPick: () => takeBack(i) }))}
                    {paired && target && addedToFoe(s, false).length === 0 && <span className="scv-slot-empty">drop a creature</span>}
                    {!paired && <span className="scv-slot-empty">{target ? "pick a creature, then tap here" : "—"}</span>}
                  </div>
                  <div className="scv-match-bg" data-testid={`rev-bslot-${s}`} {...(target ? {
                    role: "button", tabIndex: 0,
                    onClick: () => placeAt({ foe: s }, true),
                    onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter") placeAt({ foe: s }, true); },
                    onDragOver: (e: DragEvent) => e.preventDefault(),
                    onDrop: (e: DragEvent) => { e.preventDefault(); placeAt({ foe: s }, true, e.dataTransfer.getData("application/x-scv-member")); },
                  } : {})}>
                    <span className="scv-match-slotlbl">✦ behind</span>
                    {paired && addedToFoe(s, true).map((i) => partyCard(i, { testId: `rev-join-${i}`, caption: "joining — tap to undo", onPick: () => takeBack(i) }))}
                    {(!paired || addedToFoe(s, true).length === 0) && <span className="scv-match-hint">magic user</span>}
                  </div>
                </div>
                <MatchChips chips={chips} side="party" testId={`rev-mods-party-${s}`} />
              </div>
            </div>
          );
          };
  const rows = [
    ...rev.matches.map((m, mi) => ({ lead: leadRank(m.sf), first: Math.min(...m.sf), el: renderMatch(m, mi) })),
    ...idleFoes.map((s) => ({ lead: leadRank([s]), first: s, el: renderIdle(s) })),
  ].sort((a, b) => b.lead - a.lead || a.first - b.first);

  // Choosing a way out: the battle view gives way to a slim bar so the map shows through (Peter's 2026-10-20 impressions, R3). Nothing is
  // lost by it: the picks and pairings live in this component's state, and Cancel brings the battle view back.
  if (retreatOpen && !deciding && retreats.length > 0) {
    return (
      <div key="retreat" className="scv-fight scv-rev-retreat" data-testid="rev-retreat">
        <h3 className="scv-fight-hd">⚔ Fight · Round {fight.round} — retreat which way?</h3>
        <div className="scv-retreat-bar" data-testid="retreat-menu">
          {retreats.map((a) => <button key={a.dir} className="scv-fight-btn" onClick={() => dispatch(a)}>{DIR_NAME[a.dir]}</button>)}
          <button className="scv-fight-btn ghost" autoFocus onClick={() => { setRetreatOpen(false); setRestored(true); }}>Cancel</button>
        </div>
      </div>
    );
  }

  // Outside the dialog: its backdrop-filter would make it the containing block for this fixed panel, pushing the panel over the dialog.
  // The title bar can swap the list for the inventory (same slot, same width); the party list is the default.
  // Every living member is listed: those already committed to the fight (in the front line or a match) stay, grayed out.
  const partyPanel = (inventory ?? (
      <PartyList testId="rev-tray" onDragStart={listDrag} onSelect={onMember} members={viewParty(state, cards)}
        fight={new Map<number, PartyRowFight>(view.party.map((u) => u.index).map((i) => {
          const taken = inPairs(usedPairs).has(i);
          const committed = !free.includes(i);
          const redeployable = mine?.kind === "redeploy" && allMoves.some((m) => m.creature === i) && !usedMoves.some((x) => x.creature === i);
          return [i, {
            strength: partyUnits.get(i)?.strength ?? 0, caster: !!partyUnits.get(i)?.caster,
            dim: committed || taken || usedChosen.includes(i) || usedMoves.some((x) => x.creature === i) || (rev.deployed.party.includes(i) && mine?.kind !== "deploy"),
            selected: picked === i || usedSel.includes(i),
            caption: committed ? (inMatch.has(i) ? "in combat" : "in front line") : usedChosen.includes(i) ? "in front line" : taken ? `vs ${strangerNames([usedPairs.find((p) => p.party === i)!.stranger])}` : usedMoves.some((x) => x.creature === i) ? "placed" : rev.deployed.party.includes(i) ? "in front" : undefined,
            onPick: mine?.kind === "deploy" || mine?.kind === "engage" ? () => tapFree(i)
              : redeployable ? () => setPicked(picked === i ? null : i) : undefined,
            draggable: redeployable || mine?.kind === "deploy" || (mine?.kind === "engage" && !taken) || undefined,
          }] as [number, PartyRowFight];
        }))} />
    ));

  // The rules for the decision the game is asking for now (the "?" beside the action buttons).
  const stepTopics: string[] = rev.standoff ? ["rc-roll", "fight-retreat"]
    : mine?.kind === "scroll" ? ["rc-scroll"]
    : mine?.kind === "deploy" && !forcedDeploy ? ["rc-front-line"]
    : mine?.kind === "engage" && !autoPairs ? ["rc-pairing", "rc-extras", "rc-tags"]
    : mine?.kind === "redeploy" ? ["rc-extras", "rc-tags"]
    : rev.review ? ["rc-look"]
    : [];

  return (
    <>
    {!listHidden && partyPanel}
    <div key="fight" className={`scv-fight scv-rev${listHidden ? "" : " with-list"}${restored ? " scv-rev-restore" : ""}`} data-testid="rev-fight">
      {introDue && (
        <div className="scv-ghouls" role="dialog" aria-label="Ghouls attack" data-testid="ghouls-intro">
          <div className="scv-ghouls-mist" aria-hidden="true" />
          <div className="scv-ghouls-card">
            <div className="scv-ghouls-skull" aria-hidden="true">☠</div>
            <h2 className="scv-ghouls-title">Ghouls attack!</h2>
            <p className="scv-ghouls-lede">They boil out of the dark: <b>{state.strangers.length}</b> of them, one for every creature in your party.</p>
            <ul className="scv-ghouls-facts">
              <li>Each Ghoul fights at <b>strength 2</b>, and neither side has surprise.</li>
              <li>Each of your creatures faces one, <b>one round only</b> — whoever loses a duel is slain, and any Ghoul left then withdraws.</li>
              <li>Your <b>heavy treasure is dropped</b> for the fight, and taken back afterwards.</li>
              <li>The Ghouls stay here and <b>attack the next party</b> that comes in.</li>
            </ul>
            <HelpButton topics={["hazard-ghouls"]} label="Help with the Ghouls" />
            <button className="scv-fight-btn primary" autoFocus onClick={() => setSeen(true)}>Face the Ghouls ☠</button>
          </div>
        </div>
      )}
      <div className="scv-fight-top">
        <h3 className="scv-fight-hd">⚔ Fight · Round {fight.round} <HelpButton topics={["rc-overview", "rc-tags", "rc-roll", "fight-surprise", "fight-armed", "fight-retreat", "tip-armed"]} label="Help with the revised combat" /></h3>
        {fight.round === 1 && fight.surprise !== 0 && (
          <span className={`scv-fight-banner ${fight.surprise === 1 ? "good" : "bad"}`}>
            {fight.surprise === 1 ? "You took them by surprise — +1 this round" : "The strangers surprised you — −1 this round"}
          </span>
        )}
        {rev.review && <span className="scv-fight-banner" data-testid="rev-review">{rev.attacker === "strangers" ? "The attackers have chosen their targets…" : "The strangers have taken their places"}</span>}
        <span className="scv-fight-cap">{rev.attacker === "party" ? "You attack" : "They attack"} · your dice {bonus >= 0 ? "+" : "−"}{Math.abs(bonus)}</span>
      </div>
      <UnusedGearNote state={state} />

      {/* One row per combat, as in the original battle plan: the foe(s) on the left, the strength tally, then the party's side.
          Matches already in play come first, then every stranger not yet in one (a pairing under way shows in its row). */}
      <div className="scv-rev-board">
        {mine?.kind === "deploy" && !forcedDeploy && (
          <div className={"scv-match-front scv-rev-frontline is-target"} data-testid="rev-frontline" data-tutorial-action="frontline" onClick={frontSelected}
               onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); dropFront(e.dataTransfer.getData("application/x-scv-member")); }}>
            <span className="scv-match-slotlbl">⚔ your front line (at least {mine.min})</span>
            {usedChosen.map((i) => partyCard(i, { testId: `rev-front-${i}`, caption: "tap to take back", onPick: () => tapFree(i) }))}
            {usedChosen.length < mine.min && <span className="scv-slot-empty">{sel.length > 0 ? `tap here to move the ${sel.length} selected` : "select creatures, then drag or tap here"}</span>}
          </div>
        )}
        {/* A creature the player stood in the front line that the attacker did not pair is a spare: it stays visible in the front line
            (GitHub #73), where it can be sent into a match or behind one, instead of vanishing from the board until it is placed. */}
        {mine?.kind !== "deploy" && spares.length > 0 && (
          <div className="scv-match-front scv-rev-frontline" data-testid="rev-spares">
            <span className="scv-match-slotlbl">⚔ your front line — not paired</span>
            {spares.map((i) => partyCard(i, {
              testId: `rev-spare-${i}`, selected: picked === i,
              caption: mine?.kind === "redeploy" && allMoves.some((m) => m.creature === i) ? "tap, then choose a match" : "in front",
              onPick: mine?.kind === "redeploy" && allMoves.some((m) => m.creature === i) ? () => setPicked(picked === i ? null : i) : undefined,
            }))}
          </div>
        )}
        <div className="scv-fight-strangers" data-testid="rev-matches">
          {rows.map((r) => r.el)}
        </div>
      </div>

      {/* The Scroll is read from its own card (Book icon / Inventory) during this window; the dialog only waits, and never suggests it. */}
      {mine?.kind === "scroll" && (
        <div className="scv-rev-decision" data-testid="rev-scroll">
          <div className="scv-fight-actions">
            <button className="scv-fight-btn primary" onClick={() => dispatch({ type: "scroll", use: "decline" })}>Begin the fight</button>
          </div>
        </div>
      )}


      {free.length === 0 && inMatch.size === 0 && <span className="scv-fight-hint">no creature is free</span>}

      {listHidden && (mine?.kind === "deploy" || mine?.kind === "engage" || mine?.kind === "redeploy") && <p className="scv-fight-reason" role="status" data-testid="rev-list-hidden">The party list is hidden: press Party in the title bar to choose creatures.</p>}
      {deciding && <p className="scv-fight-reason scv-fight-deciding" role="status">The strangers are deciding…</p>}
      {forcedDeploy && <p className="scv-fight-reason scv-fight-deciding" role="status">The strangers are drawing up their line…</p>}
      {autoPairs && !introDue && <p className="scv-fight-reason scv-fight-deciding" role="status">The Ghouls close in — each of your creatures faces one…</p>}
      {mine?.kind === "redeploy" && !rev.standoff && unfightableMagicOnly(state).length > 0 && (
        <p className="scv-fight-reason" data-testid="rev-doomed">
          {(() => {
            const foe = ALL_CREATURES[state.strangers[unfightableMagicOnly(state)[0]!]!]!.name;
            return `Nobody here can face the ${foe}: if you fight on, it slays your strongest creature this round.${retreats.length ? " Retreat to escape it." : ""}`;
          })()}
        </p>
      )}
      {rev.standoff && (
        <p className="scv-fight-reason" data-testid="rev-standoff">
          A stalemate: no match can be decided any more. Retreat{retreats.length ? "" : " — if a way is open"}.
        </p>
      )}
      {mine?.kind === "engage" && !autoPairs && <p className="scv-fight-sub scv-fight-sub-main" data-testid="rev-engage-hint">Pair each of your fighters with a foe. Spare creatures can join a pairing, or stand behind it if they are casters. Nothing is final until you roll.</p>}
      {refusal && placing && <p className="scv-fight-reason" role="status" data-testid="rev-refusal">{refusal}</p>}
      {mine?.kind === "engage" && engageBad && usedPairs.length > 0 && <p className="scv-fight-reason">{engageBad}</p>}
      {mine?.kind === "deploy" && !forcedDeploy && usedChosen.length > 0 && deployBad && <p className="scv-fight-reason">{deployBad}</p>}

      <div className="scv-fight-actions">
        {stepTopics.length > 0 && <HelpButton topics={stepTopics} label="Help with this step" up />}
        {mine?.kind === "deploy" && !forcedDeploy && (
          <button className="scv-fight-btn primary" data-tutorial-action="deploy" disabled={deployBad !== null} onClick={() => dispatch({ type: "deploy", creatures: usedChosen })}>
            Stand in the front line
          </button>
        )}
        {mine?.kind === "engage" && (
          <>
            <button className="scv-fight-btn primary" data-tutorial-action="engage" disabled={engageBad !== null} onClick={() => dispatch({ type: "engage", pairs: usedPairs, moves: usedMoves })}>Roll the Round ⚔</button>
            {!forcedPairs && <button className="scv-fight-btn ghost" onClick={() => { setPairs([]); setPlaced([]); setPicked(null); }}>Undo pairings</button>}
            {forcedPairs && usedMoves.length > 0 && <button className="scv-fight-btn ghost" onClick={() => { setPlaced([]); setPicked(null); }}>Undo placements</button>}
          </>
        )}
        {mine?.kind === "redeploy" && (
          <>
            <button className="scv-fight-btn primary" data-tutorial-action="redeploy" disabled={redeployBad !== null} onClick={() => dispatch({ type: "redeploy", moves: usedMoves })}>Roll the Round ⚔</button>
            {usedMoves.length > 0 && <button className="scv-fight-btn ghost" onClick={() => { setPlaced([]); setPicked(null); }}>Undo moves</button>}
          </>
        )}
        {!deciding && retreats.length > 0 && <button className="scv-fight-btn" onClick={() => setRetreatOpen(true)}>Retreat…</button>}
      </div>
    </div>
    </>
  );
}
