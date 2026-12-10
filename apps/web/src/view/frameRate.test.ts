import { describe, it, expect } from "vitest";
import { shouldDraw } from "./frameRate";

/** Redraws in one second of screen refreshes at `hz`. */
function drawsPerSecond(hz: number, busy: boolean): number {
  let last = -1000, n = 0;
  for (let i = 0; i < hz; i++) {
    const now = (i * 1000) / hz;
    if (shouldDraw(now, last, busy)) { last = now; n++; }
  }
  return n;
}

describe("the cave's redraw rate", () => {
  it("is every screen refresh while something is moving", () => {
    expect(drawsPerSecond(60, true)).toBe(60);
    expect(drawsPerSecond(120, true)).toBe(120);
  });
  it("is 30 a second when idle, on 60 and 120 Hz screens", () => {
    expect(drawsPerSecond(60, false)).toBe(30);
    expect(drawsPerSecond(120, false)).toBe(30);
  });
  it("stays close to 30 a second on screens that do not divide evenly", () => {
    for (const hz of [75, 90, 144]) {
      expect(drawsPerSecond(hz, false)).toBeGreaterThanOrEqual(25);
      expect(drawsPerSecond(hz, false)).toBeLessThanOrEqual(38);
    }
  });
});
