import { useEffect, useRef, useState } from "react";
import {
  ALL_CREATURES, ALL_TREASURES, ALL_HAZARD_NAMES, C_SIBYL,
  CREATURES, TREASURES, HAZARD_NAMES,
  SPECIAL_DEEP_POOL, SPECIAL_VIPER_PIT, SPECIAL_TOMB, SPECIAL_GREAT_HALL,
  SPECIAL_CHASM, SPECIAL_BELL_ROPE, SPECIAL_LAIR, SPECIAL_WHIRLPOOL, SPECIAL_GALLERY, SPECIAL_WELL,
  TILE_CHAMBER, TILE_CHAMBER_NES, TILE_CHAMBER_NEW, TILE_CHAMBER_NSW, TILE_CHAMBER_ESW,
  TILE_TUNNEL_NE, TILE_TUNNEL_NS, TILE_TUNNEL_NW, TILE_TUNNEL_EW, TILE_TUNNEL_SW,
  TILE_TUNNEL_NES, TILE_TUNNEL_NEW, TILE_TUNNEL_NSW, TILE_TUNNEL_ESW, TILE_TUNNEL_NESW, TILE_TUNNEL_ES,
  TILE_TUNNEL_NE_D, TILE_TUNNEL_NS_D, TILE_TUNNEL_EW_U, TILE_TUNNEL_SW_D,
  TILE_TUNNEL_NES_U, TILE_TUNNEL_NES_D, TILE_TUNNEL_NEW_U, TILE_TUNNEL_NEW_D,
  TILE_TUNNEL_NSW_U, TILE_TUNNEL_NSW_D, TILE_TUNNEL_ESW_U, TILE_TUNNEL_ESW_D,
  TILE_TUNNEL_NESW_U, TILE_TUNNEL_NESW_D, TILE_TUNNEL_NESW_UD,
  DIR_N, DIR_E, DIR_S, DIR_W, DIR_UP, DIR_DOWN,
  type GameState, type GameAction,
} from "@sorcerers-cave/engine";

const SPECIAL_AREA_OPTIONS = [
  { id: SPECIAL_DEEP_POOL, label: "Deep Pool" },
  { id: SPECIAL_VIPER_PIT, label: "Viper Pit" },
  { id: SPECIAL_TOMB, label: "Tomb of Kings" },
  { id: SPECIAL_GREAT_HALL, label: "Great Hall" },
  { id: SPECIAL_CHASM, label: "The Chasm" },
  { id: SPECIAL_BELL_ROPE, label: "The Bell Rope" },
  { id: SPECIAL_LAIR, label: "The Lair" },
  { id: SPECIAL_WHIRLPOOL, label: "The Whirlpool" },
  { id: SPECIAL_GALLERY, label: "The Gallery" },
  { id: SPECIAL_WELL, label: "The Well" },
];
// Select any area tile (2026-09-11): one normal chamber, plus one tunnel per exit shape that
// actually exists in the deck — every 2/3/4-way junction of N/E/S/W (SC-Test-8), including any
// printed stairUp/stairDown variant of that shape (SC-Test-9). TILE_TUNNEL_ES is the sole kit-only
// option (it exists only on an extension-kit tile); NW and ES have no stair variants — every NW/ES
// tile in the deck is plain. Blocked-exit chambers (2026-09-20, SC-Test-11): four more options place
// a genuine chamber (contents can still be scripted via "Queue next chamber" below) missing exactly
// one exit — the deck never omits more than one door from a chamber, so one id per missing direction
// covers every such card; none are kit-only.
const PLAIN_TILE_OPTIONS = [
  { id: TILE_CHAMBER, label: "Normal chamber" },
  { id: TILE_CHAMBER_NES, label: "Chamber (no west exit)" },
  { id: TILE_CHAMBER_NEW, label: "Chamber (no south exit)" },
  { id: TILE_CHAMBER_NSW, label: "Chamber (no east exit)" },
  { id: TILE_CHAMBER_ESW, label: "Chamber (no north exit)" },
  { id: TILE_TUNNEL_NE, label: "Tunnel NE" },
  { id: TILE_TUNNEL_NE_D, label: "Tunnel NE (stair down)" },
  { id: TILE_TUNNEL_NS, label: "Tunnel NS" },
  { id: TILE_TUNNEL_NS_D, label: "Tunnel NS (stair down)" },
  { id: TILE_TUNNEL_NW, label: "Tunnel NW" },
  { id: TILE_TUNNEL_EW, label: "Tunnel EW" },
  { id: TILE_TUNNEL_EW_U, label: "Tunnel EW (stair up)" },
  { id: TILE_TUNNEL_SW, label: "Tunnel SW" },
  { id: TILE_TUNNEL_SW_D, label: "Tunnel SW (stair down)" },
  { id: TILE_TUNNEL_NES, label: "Tunnel NES" },
  { id: TILE_TUNNEL_NES_U, label: "Tunnel NES (stair up)" },
  { id: TILE_TUNNEL_NES_D, label: "Tunnel NES (stair down)" },
  { id: TILE_TUNNEL_NEW, label: "Tunnel NEW" },
  { id: TILE_TUNNEL_NEW_U, label: "Tunnel NEW (stair up)" },
  { id: TILE_TUNNEL_NEW_D, label: "Tunnel NEW (stair down)" },
  { id: TILE_TUNNEL_NSW, label: "Tunnel NSW" },
  { id: TILE_TUNNEL_NSW_U, label: "Tunnel NSW (stair up)" },
  { id: TILE_TUNNEL_NSW_D, label: "Tunnel NSW (stair down)" },
  { id: TILE_TUNNEL_ESW, label: "Tunnel ESW" },
  { id: TILE_TUNNEL_ESW_U, label: "Tunnel ESW (stair up)" },
  { id: TILE_TUNNEL_ESW_D, label: "Tunnel ESW (stair down)" },
  { id: TILE_TUNNEL_NESW, label: "Tunnel NESW" },
  { id: TILE_TUNNEL_NESW_U, label: "Tunnel NESW (stair up)" },
  { id: TILE_TUNNEL_NESW_D, label: "Tunnel NESW (stair down)" },
  { id: TILE_TUNNEL_NESW_UD, label: "Tunnel NESW (stairs up & down)" },
  { id: TILE_TUNNEL_ES, label: "Tunnel ES" },
];
const SPECIAL_OPTIONS = [...SPECIAL_AREA_OPTIONS, ...PLAIN_TILE_OPTIONS];
const SPECIAL_LABEL = new Map(SPECIAL_OPTIONS.map((o) => [o.id, o.label]));
// Kit gating (SC-Test-6/SC-Test-8): every kit-only special (6-11) plus the one kit-only plain-tile
// shape (TILE_TUNNEL_ES) — everything else is available on a kit-off game.
const KIT_ONLY_IDS = new Set([SPECIAL_CHASM, SPECIAL_BELL_ROPE, SPECIAL_LAIR, SPECIAL_WHIRLPOOL, SPECIAL_GALLERY, SPECIAL_WELL, TILE_TUNNEL_ES]);

// Bug fix 2026-08-09 (QOTO-01): Up/Down were missing entirely, so a tester could never queue a
// special for a vertical move — e.g. to confirm the Whirlpool's own "no stairway may lead here"
// block (SC-EXT-6) actually fires rather than silently connecting.
const DIR_OPTIONS = [
  { dir: DIR_N, label: "North", abbr: "N" },
  { dir: DIR_E, label: "East", abbr: "E" },
  { dir: DIR_S, label: "South", abbr: "S" },
  { dir: DIR_W, label: "West", abbr: "W" },
  { dir: DIR_UP, label: "Up", abbr: "U" },
  { dir: DIR_DOWN, label: "Down", abbr: "D" },
];
const DIR_LABEL = new Map(DIR_OPTIONS.map((o) => [o.dir, o.label]));

// Next Roll Selector (2026-09-11, SC-Test-10): which test-* roll action the panel's dice section
// currently queues — "reaction" dispatches testForceReaction (unchanged); "die"/"allDice" dispatch
// testForceDie/testForceAllDice, a lower-level override for a roll that isn't a reaction at all.
type RollMode = "reaction" | "die" | "allDice";

/** One removable-chip list (strangers, treasures, or hazards) backed by local component state. */
function EntityPicker({
  label, addLabel, options, ids, onChange,
}: {
  label: string; addLabel: string; options: { id: number; name: string }[]; ids: number[]; onChange: (ids: number[]) => void;
}) {
  return (
    <div className="scv-tc-row">
      <span className="scv-tc-row-nm">{label}</span>
      <select aria-label={addLabel} value="" onChange={(e) => { if (e.target.value !== "") onChange([...ids, Number(e.target.value)]); }}>
        <option value="">{addLabel}…</option>
        {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <span className="scv-tc-chips">
        {ids.map((id, i) => (
          <button key={i} type="button" className="scv-tc-chip" onClick={() => onChange(ids.filter((_, k) => k !== i))}>
            {options.find((o) => o.id === id)?.name ?? id} ×
          </button>
        ))}
      </span>
    </div>
  );
}

/**
 * Test Mode's override controls (§Test Mode) — rendered only for a testMode:true game. Queues the
 * next area/chamber/reaction override; the tester then plays it out with the ordinary game UI.
 *
 * `onSave` (2026-09-11, save/restore a test scenario) surfaces the SAME save mutation the HUD's
 * save icon already uses — reused here purely for discoverability, so a tester mid-scenario
 * doesn't have to go hunting for the HUD button to get a shareable code for a bug report.
 */
export function TestControlsPanel({ state, dispatch, onSave, onRestart, open = true }: { state: GameState; dispatch: (a: GameAction) => void; onSave?: () => void; onRestart?: () => void; open?: boolean }) {
  const [dir, setDir] = useState(DIR_N);
  // Default to the ordinary chamber — the usual thing to script. It is a plain tile, never kit-only, so
  // the initial selection is one the engine (and the kit-filtered options below, SC-Test-6) always accepts.
  const [special, setSpecial] = useState(TILE_CHAMBER);
  const [strangers, setStrangers] = useState<number[]>([]);
  const [treasures, setTreasures] = useState<number[]>([]);
  const [hazards, setHazards] = useState<number[]>([]);
  // Next Roll Selector (2026-09-11, SC-Test-10): which of the three test-* roll actions the
  // section below queues — purely local UI state, not itself an armed override.
  const [rollMode, setRollMode] = useState<RollMode>("reaction");
  const [dieValue, setDieValue] = useState(1);
  // Repositionable/minimizable panel (2026-09-11): `pos` overrides the default CSS top/right anchor
  // once the tester drags the header; null keeps the original fixed position. `dragRef` (a ref, not
  // state) holds the in-progress drag's starting point so pointermove handlers stay cheap — it never
  // needs to trigger a re-render itself, only the `setPos` calls it makes do.
  const [pos, setPos] = useState<{ x: number; bottom: number } | null>(null);
  const [minimized, setMinimized] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origBottom: number } | null>(null);
  // A queued chamber is consumed by the move into the next area, so the creature list that fed it is
  // stale once the party enters a different area: clear it, ready for the next chamber. (Treasures and
  // hazards are left as the tester set them.) Before the early return below — hooks can't follow it.
  const lastArea = useRef(state.partyArea);
  useEffect(() => {
    if (state.partyArea === lastArea.current) return;
    lastArea.current = state.partyArea;
    setStrangers([]);
  }, [state.partyArea]);
  const bellCards = strangers.length + treasures.length + hazards.length; // the Bell Rope pull draws two cards
  if (!state.testMode || !open) return null; // `open` is driven by the title bar's T icon in the thin shell

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = panelRef.current!.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos?.x ?? rect.left, origBottom: pos?.bottom ?? window.innerHeight - rect.bottom };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    setPos({ x: d.origX + (e.clientX - d.startX), bottom: d.origBottom - (e.clientY - d.startY) });
  };
  const endDrag = () => { dragRef.current = null; };

  // Kit gating (SC-Test-6/SC-Test-8): a kit-off game rejects kit-only content, so don't even
  // offer it — creature/treasure/hazard ids beyond the base tables' own lengths are kit-only;
  // specials/tiles are named explicitly in KIT_ONLY_IDS since that set isn't a contiguous range.
  const kitOn = !!state.variants?.extensionKit;
  const specialAreaOptions = kitOn ? SPECIAL_AREA_OPTIONS : SPECIAL_AREA_OPTIONS.filter((o) => !KIT_ONLY_IDS.has(o.id));
  const plainTileOptions = kitOn ? PLAIN_TILE_OPTIONS : PLAIN_TILE_OPTIONS.filter((o) => !KIT_ONLY_IDS.has(o.id));
  // The Sibyl (SC-SIB-1) is offered as a scripted stranger only when this game has her variant on.
  const sibylOn = !!state.variants?.sibyl;
  const creatureOptions = ALL_CREATURES.filter((c) => (c.id < CREATURES.length ? true : c.id === C_SIBYL ? sibylOn : kitOn));
  const treasureOptions = kitOn ? ALL_TREASURES : ALL_TREASURES.filter((t) => t.id < TREASURES.length);
  const hazardOptions = kitOn ? ALL_HAZARD_NAMES : ALL_HAZARD_NAMES.slice(0, HAZARD_NAMES.length);

  return (
    <div
      ref={panelRef}
      className="scv-tc"
      data-testid="test-controls"
      // Once moved, the panel is anchored by its BOTTOM edge: parked along the foot of the screen, minimizing and expanding
      // then grows it upwards instead of down off the screen.
      style={pos ? { left: pos.x, bottom: pos.bottom, top: "auto", right: "auto", maxHeight: `calc(100vh - ${pos.bottom}px - 20px)` } : undefined}
    >
      <div
        className="scv-tc-drag"
        data-testid="test-controls-drag"
        onPointerDown={startDrag}
        onPointerMove={onDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <h3 className="scv-tc-hd">Test Mode</h3>
        <button
          type="button"
          className="scv-tc-min"
          aria-label={minimized ? "Expand Test Mode panel" : "Minimize Test Mode panel"}
          // Bug fix (minimize button unresponsive in real browsers, not caught by jsdom tests): a
          // pointerdown here bubbles to the drag handle's own onPointerDown, which calls
          // setPointerCapture on the PARENT — that retargets the pointer's subsequent events away
          // from this button and can suppress the click a real browser would otherwise synthesize.
          // Stopping propagation here keeps this button's clicks independent of the drag handle.
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setMinimized((m) => !m)}
        >
          {minimized ? "▢" : "–"}
        </button>
      </div>

      {minimized ? null : (
      <>
      {(onSave || onRestart) && (
        <div className="scv-tc-section">
          <div className="scv-tc-row">
            {onSave && <button type="button" onClick={onSave}>Save scenario</button>}
            {onRestart && <button type="button" onClick={onRestart}>Restart</button>}
          </div>
        </div>
      )}

      <div className="scv-tc-section">
        <div className="scv-tc-row">
          <fieldset className="scv-tc-dir">
            <legend>Next area — direction</legend>
            {DIR_OPTIONS.map((o) => (
              <label key={o.dir}
                     title={o.label}>
                <input type="radio"
                       name="next-area-direction"
                       aria-label={o.label}
                       value={o.dir}
                       checked={dir === o.dir}
                       onChange={() => setDir(o.dir)} />
                {o.abbr}
              </label>
            ))}
          </fieldset>
          <label>
            Next area — special
            <select aria-label="Next area — special" value={special} onChange={(e) => setSpecial(Number(e.target.value))}>
              <optgroup label="Special areas">
                {specialAreaOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </optgroup>
              <optgroup label="Plain tiles">
                {plainTileOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </optgroup>
            </select>
          </label>
          <button type="button" onClick={() => dispatch({ type: "testPlaceArea", dir, special })}>Queue next area</button>
        </div>
        {state.testNextArea && (
          <p className="scv-tc-armed">
            Armed: {SPECIAL_LABEL.get(state.testNextArea.special)} to the {DIR_LABEL.get(state.testNextArea.dir)}
          </p>
        )}
      </div>

      <div className="scv-tc-section">
        <EntityPicker
          label="Strangers" addLabel="Add a creature"
          options={creatureOptions.map((c) => ({ id: c.id, name: c.name }))}
          ids={strangers} onChange={setStrangers}
        />
        <EntityPicker
          label="Treasures" addLabel="Add a treasure"
          options={treasureOptions.map((t) => ({ id: t.id, name: t.name }))}
          ids={treasures} onChange={setTreasures}
        />
        <EntityPicker
          label="Hazards" addLabel="Add a hazard"
          options={hazardOptions.map((name, id) => ({ id, name }))}
          ids={hazards} onChange={setHazards}
        />
        <button type="button" onClick={() => dispatch({ type: "testSetChamber", strangers, treasures, hazards })}>
          Queue next chamber
        </button>
        {state.testNextChamber && (
          <p className="scv-tc-armed">
            Armed: {state.testNextChamber.strangers.length} strangers, {state.testNextChamber.treasures.length} treasures, {state.testNextChamber.hazards.length} hazards
          </p>
        )}
        {/* The Bell Rope's pull (a roll of 4-6) draws two cards: the lists above can script them instead, one or two in total. */}
        <button type="button"
                disabled={bellCards < 1 || bellCards > 2}
                title="Choose the cards the next Bell Rope pull draws: one or two in total from the lists above. The pull then always draws them, whatever the die rolls."
                onClick={() => dispatch({ type: "testSetBellCards", strangers, treasures, hazards })}>
          Queue Bell Rope cards
        </button>
        {bellCards > 2 && <p className="scv-tc-armed">The Bell Rope draws two cards: choose no more than two.</p>}
        {state.testNextBellCards && (
          <p className="scv-tc-armed">
            Armed for the next Bell Rope pull: {state.testNextBellCards.strangers.length} strangers, {state.testNextBellCards.treasures.length} treasures, {state.testNextBellCards.hazards.length} hazards
          </p>
        )}
      </div>

      <div className="scv-tc-section">
        <label>
          Next Roll Selector
          <select aria-label="Next Roll Selector" value={rollMode} onChange={(e) => setRollMode(e.target.value as RollMode)}>
            <option value="reaction">Next Reaction Roll</option>
            <option value="die">Next Single Die Roll</option>
            <option value="allDice">All Die Rolls Until End Of Turn</option>
          </select>
        </label>
        {rollMode === "reaction" ? (
          <div className="scv-tc-row">
            {(["friendly", "indifferent", "hostile"] as const).map((outcome) => (
              <button key={outcome} type="button" onClick={() => dispatch({ type: "testForceReaction", outcome })}>
                {outcome}
              </button>
            ))}
          </div>
        ) : (
          <div className="scv-tc-row">
            <select aria-label="Die value" value={dieValue} onChange={(e) => setDieValue(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <button
              type="button"
              onClick={() => dispatch(
                rollMode === "die" ? { type: "testForceDie", value: dieValue } : { type: "testForceAllDice", value: dieValue },
              )}
            >
              {rollMode === "die" ? "Queue next die" : "Queue for rest of turn"}
            </button>
          </div>
        )}
        {state.testNextReaction && <p className="scv-tc-armed">Armed: next reaction {state.testNextReaction}</p>}
        {state.testNextDie !== undefined && <p className="scv-tc-armed">Armed: next die = {state.testNextDie}</p>}
        {state.testAllDiceRoll !== undefined && (
          <p className="scv-tc-armed">Armed: all dice = {state.testAllDiceRoll} until end of turn</p>
        )}
      </div>

      {/* Sealed dead ends: end exploration now, so the cave seals (the tremor plays once the party is exploring). Cannot be undone. */}
      <div className="scv-tc-section">
        <div className="scv-tc-row">
          <span className="scv-tc-row-nm" data-testid="tc-pack-left">Area pack: {state.largePack.length - state.largeIdx} left</span>
          <button type="button" disabled={state.largeIdx >= state.largePack.length} onClick={() => dispatch({ type: "testEmptyPack" })}
                  title="Set aside every area card still in the pack, so exploration is over and the cave is sealed. Cannot be undone.">
            Empty the pack
          </button>
        </div>
      </div>

      <button type="button" className="scv-tc-clear" onClick={() => dispatch({ type: "testClearOverrides" })}>
        Clear all overrides
      </button>
      </>
      )}
    </div>
  );
}
