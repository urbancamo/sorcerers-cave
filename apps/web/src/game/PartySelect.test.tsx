import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { describe, it, expect, vi } from "vitest";
import { PartySelect } from "./PartySelect";

/** The `.scv-card-cost` text ("cost N · n/avail") for the named creature's card — scoped so it
 *  can't collide with another creature that happens to share the same cost/stock numbers. */
const costOf = (name: RegExp) => within(screen.getByText(name, { selector: ".scv-card-nm" }).closest(".scv-card")!);

// Give every creature card a stub art file so the cards are zoomable in tests.
vi.mock("../data/manifest", () => ({
  loadManifest: () => Promise.resolve({ cards: [] }),
  resolveCard: (_cat: string, id: number) => ({ file: `/c${id}.png` }),
}));

describe("PartySelect", () => {
  it("shows a clicked card in the card panel, with the manual's help, and closes again", () => {
    render(<PartySelect onConfirm={() => {}} />);
    expect(screen.queryByLabelText("Card panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /show the woman card/i }));
    const panel = within(screen.getByLabelText("Card panel"));
    expect(panel.getByText("Recruit")).toBeInTheDocument();
    expect(panel.getByText(/Cost 2 · worth 5 pts/)).toBeInTheDocument();
    expect(panel.getByText(/Fighting strength 2/)).toBeInTheDocument();
    expect(panel.getByTestId("card-help")).toHaveTextContent(/Befriends the Unicorn/);
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    expect(screen.queryByLabelText("Card panel")).toBeNull();
  });

  it("switches the panel to another card, toggles off on the same card, and closes on Escape", () => {
    render(<PartySelect onConfirm={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /show the woman card/i }));
    fireEvent.click(screen.getByRole("button", { name: /show the dwarf card/i }));
    expect(screen.getByLabelText("Card panel").querySelector(".scv-cp-name")).toHaveTextContent("Dwarf");
    fireEvent.click(screen.getByRole("button", { name: /show the dwarf card/i }));
    expect(screen.queryByLabelText("Card panel")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /show the dwarf card/i }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByLabelText("Card panel")).toBeNull();
  });

  it("does not enlarge the card picture into a lightbox", () => {
    render(<PartySelect onConfirm={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /show the woman card/i }));
    expect(screen.queryByTestId("card-zoom")).toBeNull();
  });

  it("confirms a budget-valid party and reports the picks", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} />);
    // add one Woman (cost 2) — within the budget of 6
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([6], "yellow"); // default party colour
  });

  it("shows the reason when starting is refused (too many games started), and lets the player try again", async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new ConvexError("Too many games started. Please try again in about 10 minutes.")).mockResolvedValue(undefined);
    render(<PartySelect onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many games started. Please try again in about 10 minutes.");
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull()); // cleared on the next try
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it("says something plain when starting fails for another reason", async () => {
    render(<PartySelect onConfirm={() => Promise.reject(new Error("[CONVEX M(game:newGame)] Server Error"))} />);
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The game could not be started. Please try again.");
  });

  it("selects a party colour and reports it on confirm", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i }));
    fireEvent.click(screen.getByRole("button", { name: /party colour blue/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([6], "blue");
  });

  it("disables Confirm when nothing is picked and when over budget", () => {
    render(<PartySelect onConfirm={() => {}} />);
    const confirm = screen.getByRole("button", { name: /^Enter the cave/i });
    expect(confirm).toBeDisabled(); // empty party is invalid
    // a Hero (cost 6) is valid; a second pick over budget disables again
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i }));
    expect(confirm).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i })); // 6+2 = 8 > 6
    expect(confirm).toBeDisabled();
  });

  it("without kitToggle, shows no Extension kit switch and reports no variants on confirm (byte-identity)", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} />);
    expect(screen.queryByRole("checkbox", { name: /extension kit/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([0], "yellow"); // no trailing variants arg — byte-identical call shape
  });
});

describe("PartySelect — extension kit toggle (SC-EXT-29, design US-01/§1.3)", () => {
  it("shows the switch + caption when kitToggle is set, off by default (base roster only)", () => {
    render(<PartySelect onConfirm={() => {}} kitToggle />);
    const toggle = screen.getByRole("checkbox", { name: /extension kit/i });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/adds 30 area tiles and 30 cards to the decks/i)).toBeInTheDocument();
    // Kit starters are not offered yet.
    expect(screen.queryByRole("button", { name: /add witch/i })).toBeNull();
    // Ogre shows cost 4, the same as with the kit on (Peter, 2026-11-10).
    expect(costOf(/^Ogre$/).getByText(/cost 4 · 0\/3/)).toBeInTheDocument();
  });

  it("turning the kit on extends the roster with the five kit starters at official costs/stock", () => {
    render(<PartySelect onConfirm={() => {}} kitToggle />);
    fireEvent.click(screen.getByRole("checkbox", { name: /extension kit/i }));
    expect(screen.getByRole("button", { name: /add witch/i })).toBeInTheDocument();
    expect(costOf(/^Witch$/).getByText(/cost 5 · 0\/3/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add scholar/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add thief/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add lion/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add wolf/i })).toBeInTheDocument();
    // Apprentice/Demon never selectable, even kit-on.
    expect(screen.queryByRole("button", { name: /add apprentice/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /add demon/i })).toBeNull();
  });

  it("kit-on revises Ogre 5→4 and Troll 4→3, and raises Woman/Dwarf stock to 4", () => {
    render(<PartySelect onConfirm={() => {}} kitToggle />);
    fireEvent.click(screen.getByRole("checkbox", { name: /extension kit/i }));
    expect(costOf(/^Ogre$/).getByText(/cost 4 · 0\/3/)).toBeInTheDocument();
    expect(costOf(/^Troll$/).getByText(/cost 3 · 0\/3/)).toBeInTheDocument();
    expect(costOf(/^Woman$/).getByText(/cost 2 · 0\/4/)).toBeInTheDocument();
    expect(costOf(/^Dwarf$/).getByText(/cost 1 · 0\/4/)).toBeInTheDocument();
  });

  it("keeps the picks already made when the kit is switched on or off, dropping only kit-only creatures", () => {
    render(<PartySelect onConfirm={() => {}} kitToggle />);
    fireEvent.click(screen.getByRole("button", { name: /add dwarf/i }));
    const toggle = screen.getByRole("checkbox", { name: /extension kit/i });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /add witch/i }));
    expect(screen.getByRole("button", { name: /remove dwarf/i })).toBeEnabled(); // the Dwarf survived turning the kit on
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: /remove dwarf/i })).toBeEnabled(); // ...and turning it off, which only takes the Witch away
    expect(screen.queryByRole("button", { name: /remove witch/i })).toBeNull();
  });

  it("confirms a kit-on party and reports variants: { extensionKit: true }", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} kitToggle />);
    fireEvent.click(screen.getByRole("checkbox", { name: /extension kit/i }));
    fireEvent.click(screen.getByRole("button", { name: /add witch/i })); // cost 5
    fireEvent.click(screen.getByRole("button", { name: /add wolf/i }));  // cost 1 -> 6 total
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([18, 20], "yellow", { extensionKit: true });
  });

  it("toggling the kit back off drops any kit-only picks and reverts costs (byte-identity kit-off)", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} kitToggle />);
    const toggle = screen.getByRole("checkbox", { name: /extension kit/i });
    fireEvent.click(toggle); // on
    fireEvent.click(screen.getByRole("button", { name: /add witch/i }));
    fireEvent.click(toggle); // off again
    expect(screen.queryByRole("button", { name: /add witch/i })).toBeNull();
    expect(costOf(/^Ogre$/).getByText(/cost 4 · 0\/3/)).toBeInTheDocument(); // unchanged
    fireEvent.click(screen.getByRole("button", { name: /add hero/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([0], "yellow"); // no trailing variants arg — byte-identical call shape
  });

  it("labels the confirm button 'Enter the cave' with no pick count (MSW, 2026-07-28)", () => {
    render(<PartySelect onConfirm={() => {}} />);
    expect(screen.getByRole("button", { name: "Enter the cave" })).toBeInTheDocument();
  });

  it("offers a Back option when a handler is provided, and none otherwise", () => {
    const onBack = vi.fn();
    const { rerender } = render(<PartySelect onConfirm={() => {}} onBack={onBack} />);
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
    rerender(<PartySelect onConfirm={() => {}} />); // the MP draft passes no handler
    expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
  });
});

describe("PartySelect — testMode lifts party limits (docs/requirements/test-mode/2026-09-13-test-mode-party-selection.md)", () => {
  it("never disables 'add', even past a creature's normal stock", () => {
    render(<PartySelect onConfirm={() => {}} testMode />);
    const add = screen.getByRole("button", { name: /add Hero/i }); // Hero: only 1 in stock normally
    fireEvent.click(add);
    expect(add).not.toBeDisabled();
    fireEvent.click(add);
    expect(costOf(/^Hero$/).getByText(/cost 6 · 2\/∞/)).toBeInTheDocument();
  });

  it("hides the budget line and never disables Confirm for an over-budget party", () => {
    render(<PartySelect onConfirm={() => {}} testMode />);
    expect(screen.queryByText(/budget/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i })); // cost 6
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i })); // 6+2 = 8 > 6 — fine in test mode
    expect(screen.getByRole("button", { name: /^Enter the cave/i })).not.toBeDisabled();
  });

  it("still disables Confirm when nothing is picked", () => {
    render(<PartySelect onConfirm={() => {}} testMode />);
    expect(screen.getByRole("button", { name: /^Enter the cave/i })).toBeDisabled();
  });

  it("reports every pick on confirm, unconstrained by the normal budget/stock", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} testMode />);
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i }));
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i })); // 2nd Hero — over stock
    fireEvent.click(screen.getByRole("button", { name: /add Woman/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([0, 0, 6], "yellow");
  });
});

describe("PartySelect — Sibyl toggle (SC-SIB-1)", () => {
  it("shows no Sibyl switch unless sibylToggle is set", () => {
    render(<PartySelect onConfirm={() => {}} kitToggle />);
    expect(screen.queryByRole("checkbox", { name: /sibyl/i })).toBeNull();
  });

  it("with sibylToggle: off by default, and confirming reports variants { sibyl: true } when on", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} sibylToggle />);
    const toggle = screen.getByRole("checkbox", { name: /sibyl/i });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([0], "yellow", { sibyl: true });
  });

  it("kit and Sibyl together report both flags; Sibyl off keeps the old call shape", () => {
    const onConfirm = vi.fn();
    render(<PartySelect onConfirm={onConfirm} kitToggle sibylToggle />);
    fireEvent.click(screen.getByRole("checkbox", { name: /extension kit/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /sibyl/i }));
    fireEvent.click(screen.getByRole("button", { name: /add Hero/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Enter the cave/i }));
    expect(onConfirm).toHaveBeenCalledWith([0], "yellow", { extensionKit: true, sibyl: true });
  });

  it("Sibyl switched on does not change the roster or costs", () => {
    render(<PartySelect onConfirm={() => {}} sibylToggle />);
    fireEvent.click(screen.getByRole("checkbox", { name: /sibyl/i }));
    expect(screen.queryByRole("button", { name: /add sibyl/i })).toBeNull();
  });
});

describe("PartySelect help", () => {
  it("explains the budget, and the kit and Sibyl switches beside their checkboxes", () => {
    render(<PartySelect onConfirm={() => {}} kitToggle sibylToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Help with choosing a party" }));
    expect(screen.getByTestId("help-popover")).toHaveTextContent(/6 selection points/);
    fireEvent.click(screen.getByRole("button", { name: "Help with choosing a party" }));
    fireEvent.click(screen.getByRole("button", { name: "Help with the Extension kit" }));
    expect(screen.getByTestId("help-popover")).toHaveTextContent(/30 small cards/);
    // The help button sits beside the checkbox, so using it must not tick the box.
    expect(screen.getByRole("checkbox", { name: /Extension kit/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Help with the Extension kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Help with the Sibyl" }));
    expect(screen.getByTestId("help-popover")).toHaveTextContent(/never fights|cannot fight/);
  });

  it("gives each card a tooltip from the manual", () => {
    render(<PartySelect onConfirm={() => {}} />);
    expect(screen.getByRole("button", { name: /show the dwarf card/i })).toHaveAttribute("title", expect.stringMatching(/Dwarf — Guides the party safely past a trap/));
  });
});

describe("PartySelect help in the multiplayer draft", () => {
  it("also explains the shared pack when the colour is locked by the draft", () => {
    render(<PartySelect onConfirm={() => {}} lockedColor="blue" stock={{ 6: 1 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Help with choosing a party" }));
    expect(screen.getByTestId("help-popover")).toHaveTextContent(/one shared pack/);
  });
});

// jsdom lays nothing out, so this pins the rule itself. On an iPad `100vh` can be taller than what is on screen, which left the
// party screen needing two drags to get back to the top: the shell must be as tall as the visible area.
describe('menu screen height', () => {
  it('follows the visible viewport, not 100vh', () => {
    const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /^\.scv-shell \{([^}]*)\}/m.exec(css)![1]!;
    expect([...rule.matchAll(/(?<![-\w])height:\s*([^;]+);/g)].map((m) => m[1])).toEqual(['100dvh']);
  });
});

// Safari 16 (an iPad on iPadOS 16.5) sized a card's row from its picture while sizing the whole grid without it, so the last
// card ran over the party colours and the start button. The picture must take no part in layout: the box's aspect ratio sizes it.
describe('creature card art', () => {
  it('lays the picture over its box, so only the box sets the card height', () => {
    const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (selector: string) => new RegExp(`^${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`, 'm').exec(css)![1]!;
    expect(rule('.scv-card-art')).toMatch(/position:\s*relative;/);
    expect(rule('.scv-card-art img')).toMatch(/position:\s*absolute;\s*inset:\s*0;/);
  });
});
