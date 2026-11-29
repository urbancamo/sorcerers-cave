import { useEffect, useRef, useState } from "react";
import { SealingShow, type SealShowItem } from "./SealingShow";
import type { Seal } from "./sealing";
import type { CaveEngine } from "./ports";
import type { GameState } from "@sorcerers-cave/engine";
import { loadManifest, indexTilesById, resolveDeadEnd, resolveSeal, type CardArt } from "../data/manifest";
import { boot, type ViewPartyMember } from "./cave3d";
import type { Card, Area } from "./ports";
import { viewParty } from "./viewParty";
import { CaveHud, cursesInForce } from "./CaveHud";
import { partyColorHex, type PartyColor } from "../game/partyColors";

const TILE_AR = 1728 / 1210; // all tiles are 1728×1210 landscape (manifest)

/** The camera/selection handles the 3D view gives its parent. */
export interface CaveApi {
  focusArea: (a: { col: number; row: number; level: number }) => void;
  frameArea: (a: { col: number; row: number; level: number }, instant?: boolean) => void;
  snapOnArrival: () => void;
  setPicker: (opts: { destinations: { idx: number; col: number; row: number; level: number }[]; onPick: (idx: number) => void; prompt?: string } | null) => void;
  /** Turn a face-down tile up for a few seconds, then down again (the Sibyl's look). */
  peekTile: (a: { col: number; row: number; level: number }) => void;
  /** Client-pixel position of an exit marker (N/E/S/W/U/D), or null when that exit has none (the tutorial's spotlight). */
  markerScreenPos: (dir: string) => { x: number; y: number } | null;
}

/** Mounts the vanilla Three.js renderer, booted from the injected engine adapter. */
/** Other parties' map positions in a multiplayer game (small coloured pins). */
export interface OtherPartyToken {
  color: string; col: number; row: number; level: number;
  // Precise Locations (engine SC-10.5): a rival's sub-location, when the caller has it available —
  // renders at its own doorway offset instead of the generic same-tile fan. Optional/forward-
  // compatible: no current caller populates this yet (playView's per-seat projection would need
  // prev/phase/fellThroughTrap/subLocation added to compute it — a follow-up, not wired in this pass).
  subLocation?: { at: 'doorway' | 'centre' | 'island'; dir?: 'N' | 'E' | 'S' | 'W' };
}

export function CaveCanvas({ engine, state, canAct, color, onPartyClick, onSave, onLog, onQuit, code, otherParties, onReady, multiplayer, turnLabel, turnColor, shell }: { engine: CaveEngine; state: GameState; canAct?: boolean; color: PartyColor; onPartyClick?: () => void; onSave?: () => void; onLog?: () => void; onQuit?: () => void; code?: string; otherParties?: OtherPartyToken[]; onReady?: (api: CaveApi) => void; multiplayer?: boolean; turnLabel?: string; turnColor?: string; shell?: { left: string | null; right: string | null; onSelectCard: (card: Card | null, where: string, explicit: boolean) => void; onSelectMember: (member: ViewPartyMember) => void; onSelectArea?: (area: Area, file: string | null, rot: number) => void } }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const ctrl = useRef<{ dispose(): void; refresh(canAct?: boolean): void; laySeal?: (seal: Seal) => void; setParty(p: ReturnType<typeof viewParty>): void; setPicker?: CaveApi["setPicker"]; snapOnArrival?: CaveApi["snapOnArrival"]; peekTile?: CaveApi["peekTile"]; markerScreenPos?: CaveApi["markerScreenPos"]; setOtherParties?: (list: OtherPartyToken[]) => void; focusArea?: (a: { col: number; row: number; level: number }) => void; frameArea?: (a: { col: number; row: number; level: number }, instant?: boolean) => void } | null>(null);
  const cardsRef = useRef<CardArt[]>([]); // small-card art for resolving carried items in the roster
  const colorRef = useRef(color);
  colorRef.current = color;
  const otherRef = useRef<OtherPartyToken[]>(otherParties ?? []);
  otherRef.current = otherParties ?? [];
  const onQuitRef = useRef(onQuit);
  onQuitRef.current = onQuit;
  const shellRef = useRef(shell);
  shellRef.current = shell;
  // The cave was just sealed (the last area card drawn): the seals wait for the tremor, which starts once the party is back to exploring
  // with nothing else on screen (not over an encounter that the last card brought).
  const [sealing, setSealing] = useState<SealShowItem[] | null>(null);
  const sealReady = state.phase === "explore" && canAct !== false;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let cancelled = false;
    void (async () => {
      const { tiles, cards, deadEnds, sealedEnds } = await loadManifest();
      if (cancelled) return;
      cardsRef.current = cards;
      ctrl.current = await boot({
        mount,
        engine,
        tiles: indexTilesById(tiles),
        deadEnd: (exits) => resolveDeadEnd(exits, deadEnds ?? [])?.file ?? null, // (mocked manifests may carry none)
        sealed: (exits) => resolveSeal(exits, sealedEnds ?? [])?.file ?? null,
        onSealing: (seals) => setSealing((cur) => [...(cur ?? []), ...seals]),
        party: viewParty(state, cards),
        tileAR: TILE_AR,
        partyColor: partyColorHex(colorRef.current),
        multiplayer,
        onSelectCard: (card, where, explicit) => shellRef.current?.onSelectCard(card, where, explicit),
        onSelectMember: (m) => shellRef.current?.onSelectMember(m),
        ...(shellRef.current?.onSelectArea ? { onSelectArea: (a, file, rot) => shellRef.current?.onSelectArea?.(a, file, rot) } : {}),
        onQuit: onQuitRef.current ? () => onQuitRef.current?.() : undefined,
      });
      ctrl.current?.setOtherParties?.(otherRef.current); // apply any pins known at boot
      onReady?.({ focusArea: (a) => ctrl.current?.focusArea?.(a), frameArea: (a, instant) => ctrl.current?.frameArea?.(a, instant), setPicker: (o) => ctrl.current?.setPicker?.(o), snapOnArrival: () => ctrl.current?.snapOnArrival?.(), peekTile: (a) => ctrl.current?.peekTile?.(a), markerScreenPos: (d) => ctrl.current?.markerScreenPos?.(d) ?? null }); // hand the camera API to the parent
    })();
    return () => {
      cancelled = true;
      ctrl.current?.dispose();
      ctrl.current = null;
    };
    // Boot once per engine instance; live updates flow through the adapter the renderer already holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  // Panel-driven resolution mutates engine state outside the renderer's own doMove,
  // so re-sync the scene (roster after a join/death, exit markers, HUD, floor cards) on state
  // change. Also re-sync on `canAct` alone: an "Aftermath" notice with no relocation (e.g. a
  // plain Deep Pool crossing) holds the presentation via `notices` only, never `heldState` — so
  // `state` (GameScreen's `displayState`) never changes reference across the notice's whole
  // show/dismiss cycle, and this effect would otherwise never re-fire to refresh the exit
  // markers once the notice clears and `engine.openMoves()` is legal again.
  useEffect(() => {
    ctrl.current?.setParty(viewParty(state, cardsRef.current));
    ctrl.current?.refresh(canAct);
  }, [state, canAct]);

  // Multiplayer: place the other parties' pins (reactively as they move).
  useEffect(() => {
    ctrl.current?.setOtherParties?.(otherParties ?? []);
  }, [otherParties]);

  return (
    <>
      <CaveHud mountRef={mountRef} onPartyClick={onPartyClick} onSave={onSave} onLog={onLog} code={code} turnLabel={turnLabel} turnColor={turnColor} curses={cursesInForce(state)} kitActive={!!state.variants?.extensionKit} testMode={!!state.testMode} shell={!!shell} leftSlot={shell?.left} rightSlot={shell?.right} />
      {sealing && sealReady && <SealingShow seals={sealing} onLay={(seal) => ctrl.current?.laySeal?.(seal)} onDone={() => setSealing(null)} />}
    </>
  );
}
