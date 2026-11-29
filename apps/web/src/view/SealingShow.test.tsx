import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { SealingShow, crackPaths, SEAL_LEAD_MS, SEAL_LAY_MS, QUAKE_MS, SEALED_TITLE, type SealShowItem } from "./SealingShow";

const seals: SealShowItem[] = [
  { level: 3, col: 1, row: 0, exits: "W", file: "/assets/dead-ends/DEAD-W-SEALED.jpg" },
  { level: 2, col: 0, row: -1, exits: "S", file: "/assets/dead-ends/DEAD-S-SEALED.jpg" },
  { level: 1, col: 4, row: 2, exits: "NE", file: "/assets/dead-ends/DEAD-NE-SEALED.jpg" },
];

afterEach(() => vi.useRealTimers());

describe("crackPaths", () => {
  it("draws the same cracks for the same seed, and different ones for another", () => {
    const a = crackPaths(42), b = crackPaths(42);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(7);
    expect(crackPaths(43)).not.toEqual(a);
  });
});

describe("SealingShow", () => {
  it("after a short pause the cave shudders and cracks; every seal is laid once during it; then the closing panel", () => {
    vi.useFakeTimers();
    const onLay = vi.fn(), onDone = vi.fn();
    render(<SealingShow seals={seals} onLay={onLay} onDone={onDone} />);
    expect(screen.queryByTestId("seal-show")).toBeNull();
    act(() => { vi.advanceTimersByTime(SEAL_LEAD_MS); });
    expect(screen.getByTestId("seal-show")).toBeInTheDocument();
    expect(document.body).toHaveClass("scv-quake");
    expect(onLay).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(SEAL_LAY_MS); });
    expect(onLay.mock.calls.map((c) => c[0])).toEqual(seals);
    act(() => { vi.advanceTimersByTime(QUAKE_MS - SEAL_LAY_MS); });
    expect(document.body).not.toHaveClass("scv-quake");
    expect(onLay).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("dialog", { name: SEALED_TITLE })).toHaveTextContent(/failsafe spell/);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onDone).toHaveBeenCalled();
  });

  it("a click skips to the panel, laying every seal once", () => {
    vi.useFakeTimers();
    const onLay = vi.fn();
    render(<SealingShow seals={seals} onLay={onLay} onDone={() => {}} />);
    act(() => { vi.advanceTimersByTime(SEAL_LEAD_MS); });
    fireEvent.click(screen.getByTestId("seal-show"));
    expect(onLay.mock.calls.map((c) => c[0])).toEqual(seals);
    expect(screen.getByTestId("sealed-panel")).toBeInTheDocument();
    expect(document.body).not.toHaveClass("scv-quake");
  });
});
