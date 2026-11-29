import { useEffect, useMemo, useRef, useState } from "react";
import type { Seal } from "./sealing";

export type SealShowItem = Seal & { file: string | null };

/** The words shown once the cave is sealed (Peter's idea: the Sorcerer's "failsafe" spell). */
export const SEALED_TITLE = "The Cave Is Sealed";
export const SEALED_TEXT = [
  "As the last of the cave is laid bare, a tremor runs through the rock, and stone grinds shut across every passage still unexplored.",
  "The Sorcerer was ready for this: a failsafe spell, waiting for the day some lucky adventurers dug too deeply into his secrets.",
  "Nothing new lies ahead. Make for the surface with what you have won.",
];

/** The pause before the tremor (the move that drew the last card may still be settling). */
export const SEAL_LEAD_MS = 600;
/** When, into the tremor, the sealing cards drop onto the map. */
export const SEAL_LAY_MS = 400;
/** How long the cracks show (they spread, hold, then fade) before the closing panel. */
export const QUAKE_MS = 2200;

/** A small seeded generator, so a crack pattern is fixed for one tremor. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Jagged cracks across a 1000×1000 box: each starts on an edge, wanders inward in short kinked steps and throws off a branch or two.
 * Returns SVG path data, main cracks first.
 */
export function crackPaths(seed: number, count = 7): string[] {
  const r = rng(seed);
  const out: string[] = [];
  const walk = (x: number, y: number, ang: number, steps: number, len: number, branches: number) => {
    let d = `M${x.toFixed(0)} ${y.toFixed(0)}`;
    for (let i = 0; i < steps; i++) {
      ang += (r() - 0.5) * 1.1;
      const l = len * (0.6 + r() * 0.8);
      x += Math.cos(ang) * l; y += Math.sin(ang) * l;
      d += ` L${x.toFixed(0)} ${y.toFixed(0)}`;
      if (branches > 0 && i > 1 && r() < 0.3) { branches--; walk(x, y, ang + (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.6), 3 + Math.floor(r() * 4), len * 0.6, 0); }
    }
    out.unshift(d); // the parent ahead of its branches
  };
  for (let i = 0; i < count; i++) {
    const edge = i % 4, t = 0.1 + r() * 0.8;
    const [x, y] = edge === 0 ? [t * 1000, 0] : edge === 1 ? [1000, t * 1000] : edge === 2 ? [t * 1000, 1000] : [0, t * 1000];
    const toward = Math.atan2(500 + (r() - 0.5) * 500 - y, 500 + (r() - 0.5) * 500 - x);
    walk(x, y, toward, 8 + Math.floor(r() * 7), 34, 2);
  }
  return out;
}

/**
 * The sealing of the cave (docs/requirements/sealed-dead-ends): after a short pause the cave shudders and cracks spread across the screen,
 * as if the rock were briefly alive; the sealing cards drop onto the map (`onLay`, every one) during it. A click skips to the end. Then a
 * panel tells the player why; Continue closes it (`onDone`).
 */
export function SealingShow({ seals, onLay, onDone }: { seals: SealShowItem[]; onLay: (seal: Seal) => void; onDone: () => void }) {
  const [stage, setStage] = useState<"lead" | "quake" | "panel">("lead");
  const laid = useRef(false);
  const layAll = () => { if (laid.current) return; laid.current = true; seals.forEach(onLay); };
  const cracks = useMemo(() => crackPaths(Date.now() & 0xffffffff), []);

  useEffect(() => {
    if (stage === "lead") { const t = setTimeout(() => setStage("quake"), SEAL_LEAD_MS); return () => clearTimeout(t); }
    if (stage === "panel") { layAll(); return; }
    document.body.classList.add("scv-quake");
    const lay = setTimeout(layAll, SEAL_LAY_MS);
    const end = setTimeout(() => setStage("panel"), QUAKE_MS);
    return () => { clearTimeout(lay); clearTimeout(end); document.body.classList.remove("scv-quake"); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  if (stage === "lead") return null;
  if (stage === "quake") {
    return (
      <div className="scv-seal-quake" role="status" aria-label="The cave is being sealed" data-testid="seal-show" onClick={() => setStage("panel")}
           style={{ animationDuration: `${QUAKE_MS}ms` }}>
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          {cracks.map((d, i) => (
            <g key={i} style={{ animationDelay: `${(i % 7) * 70}ms` }}>
              <path d={d} pathLength={1} className="scv-crack-shadow" />
              <path d={d} pathLength={1} className="scv-crack-rock" />
              <path d={d} pathLength={1} className="scv-crack-glow" />
            </g>
          ))}
        </svg>
      </div>
    );
  }
  return (
    <div className="scv-dice-overlay" role="dialog" aria-modal="true" aria-labelledby="scv-sealed-title" data-testid="sealed-panel">
      <div className="scv-dice-card scv-feat-panel scv-sealed-panel">
        <h2 id="scv-sealed-title" className="scv-sealed-title">{SEALED_TITLE}</h2>
        {SEALED_TEXT.map((t, i) => <p key={i} className={i === SEALED_TEXT.length - 1 ? "scv-sealed-text scv-sealed-last" : "scv-sealed-text"}>{t}</p>)}
        <button type="button" className="scv-primary" onClick={onDone} autoFocus>Continue</button>
      </div>
    </div>
  );
}
