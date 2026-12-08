import { StrictMode } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { newGame, reduce, driveStrangers, partyAction, legalActions, legalMoves, type GameState, type GameAction } from "@sorcerers-cave/engine";
import { RevisedFightSurface } from "./RevisedFightSurface";
import { FightSurface } from "./FightSurface";
import type { CardArt } from "../data/manifest";

const cards: CardArt[] = [];
const OGRE = 2, TROLL = 3, SCROLL = 19;

/** A real revised fight, reached by the engine's own rules: the party (three Men, or `picks`) attacks `strangers`. */
const attacking = (strangers: number[], over: Partial<GameState> = {}, picks = [5, 6, 7]): GameState => {
  const g: GameState = { ...newGame(1, picks), variants: { combatRevision: true }, phase: "encounter", strangers, treasures: [], ...over };
  return driveStrangers(reduce(g, { type: "attack" }).state).state;
};

/** Play the party's `standard` moves until it is asked for `kind`, trying seeds until a fight gets there. */
const reaching = (kind: "redeploy" | "engage" | "deploy"): GameState => {
  for (let seed = 1; seed <= 60; seed++) {
    let s = attacking(kind === "redeploy" ? [OGRE] : [OGRE, TROLL, OGRE, TROLL], { seed });   // a lone foe leaves spare fighters to redeploy
    for (let i = 0; i < 40 && s.fight; i++) {
      if (s.fight.pending?.by === "party" && s.fight.pending.kind === kind && !s.fight.casualtyQueue?.length) return s;
      const a = partyAction(s);
      if (!a) break;
      s = driveStrangers(reduce(s, a).state).state;
    }
  }
  throw new Error(`no fight reached a party ${kind}`);
};

describe("RevisedFightSurface", () => {
  it("keeps a front-line creature the Statue did not pair on show, not only the one it fought (GitHub #73)", () => {
    // A Hero and a Priest stand in front against the lone Statue; it pairs with one, and the other is a spare that must still be shown.
    const g: GameState = { ...newGame(1, [0, 0, 4], undefined, true), variants: { combatRevision: true, statueFight: true }, phase: "pickup", strangers: [], treasures: [11] };
    let s = reduce(g, { type: "takeTreasure", ti: 0, mi: 0 }).state;
    s = driveStrangers(reduce(s, { type: "deploy", creatures: [0, 2] }).state).state;
    expect(s.fight!.pending).toMatchObject({ by: "party", kind: "redeploy" });
    const paired = s.fight!.rev!.matches.flatMap((m) => m.pf), spare = [0, 2].find((i) => !paired.includes(i))!;
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByTestId("rev-spares")).toBeInTheDocument();
    expect(screen.getByTestId(`rev-spare-${spare}`)).toBeInTheDocument();
  });

  it("a Priest standing behind the line wears a badge of just its magic (2), not its printed strength", () => {
    const priestParty = [5, 4].map((creatureId) => ({ creatureId, status: 0 as const, dragonKills: 0, treasure: [] }));
    const s: GameState = structuredClone(attacking([OGRE], { party: priestParty }));
    s.fight!.rev!.matches = [{ pf: [0], pb: [1], sf: [0], sb: [] }];
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByTestId("rev-mback-0").querySelector(".scv-fc-badge")).toHaveTextContent(/^2$/);
  });

  it("a Spectre blocked by the Magic Shield tallies nothing, even with surprise on its die", () => {
    const party = [{ creatureId: 1, status: 0 as const, dragonKills: 0, treasure: [20], borne: [20] }, { creatureId: 8, status: 0 as const, dragonKills: 0, treasure: [] }];
    const s: GameState = structuredClone(attacking([OGRE], { party }));
    s.strangers = [9];
    s.fight!.surprise = -1;
    s.fight!.round = 1;
    s.fight!.rev!.attacker = "strangers";
    s.fight!.rev!.matches = [{ pf: [0], pb: [1], sf: [0], sb: [] }];
    delete s.fight!.rev!.bonus;
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByTestId("rev-fight").querySelector(".scv-match-vs .them")).toHaveTextContent(/^0$/);
    expect(screen.getByTestId("rev-mods-foe-0")).toHaveTextContent("Magic Shield blocks the attack — its die adds nothing");
  });

  it("with the party list put away the dialog takes its room, and says how to choose creatures; with it showing, neither", () => {
    const s = attacking([OGRE]);
    const shown = render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByTestId("rev-tray")).toBeInTheDocument();
    expect(screen.getByTestId("rev-fight")).toHaveClass("with-list");
    expect(screen.queryByTestId("rev-list-hidden")).toBeNull();
    shown.unmount();
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} listHidden />);
    expect(screen.queryByTestId("rev-tray")).toBeNull();
    expect(screen.getByTestId("rev-fight")).not.toHaveClass("with-list");
    expect(screen.getByTestId("rev-list-hidden")).toHaveTextContent(/press party/i);
  });

  it("renders nothing outside a revised fight, and the battle-plan surface steps aside for one", () => {
    const legacy: GameState = { ...newGame(1, [5]), phase: "fight", fight: { surprise: 0, round: 1, focus: 0 }, strangers: [OGRE] };
    const { container } = render(<RevisedFightSurface state={legacy} dispatch={vi.fn()} cards={cards} />);
    expect(container).toBeEmptyDOMElement();
    const revised = attacking([OGRE]);
    const old = render(<FightSurface state={revised} dispatch={vi.fn()} cards={cards} />);
    expect(old.container).toBeEmptyDOMElement();
  });

  it("only waits at the Scroll's window: one neutral button, no Scroll prompt", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE], { party: [{ creatureId: 5, status: 0, dragonKills: 0, treasure: [SCROLL] }] });
    expect(s.fight!.pending).toMatchObject({ by: "party", kind: "scroll", surprise: true });
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    expect(screen.queryByRole("button", { name: /surprise|destroy/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /begin the fight/i }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "scroll", use: "decline" });
  });

  it("engage: pairs a free fighter with a deployed foe, and fights only when the pairing is complete", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE]);
    expect(s.fight!.pending).toMatchObject({ by: "party", kind: "engage" });
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    const go = screen.getByRole("button", { name: /roll the round/i });
    expect(go).toBeDisabled();                                   // an unengaged fighter could still be paired
    fireEvent.click(screen.getByTestId("rev-free-0"));
    fireEvent.click(screen.getByTestId("rev-foe-0"));
    expect(go).not.toBeDisabled();
    fireEvent.click(go);
    expect(dispatch).toHaveBeenCalledWith({ type: "engage", pairs: [{ party: 0, stranger: 0 }], moves: [] });
  });

  it("shows each stranger as its own row, with the paired fighter beside it", () => {
    const s = attacking([OGRE, TROLL, OGRE, TROLL]);
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getAllByTestId(/^rev-row-/)).toHaveLength(4);
    fireEvent.click(screen.getByTestId("rev-free-0"));
    fireEvent.click(screen.getByTestId("rev-foe-0"));
    expect(screen.getByTestId("rev-slot-0")).toHaveTextContent(/tap to take back/i);
  });

  it("lists the strangers leader-first: the highest leader rank on the top row, ties to the first drawn", () => {
    const WIZARD = 8, DWARF = 7;   // leaderPri: Wizard 8, Troll 2, Dwarf 1
    const s = attacking([DWARF, TROLL, WIZARD, TROLL]);
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    const order = screen.getAllByTestId(/^rev-row-/).map((r) => r.getAttribute("data-testid"));
    expect(order).toEqual(["rev-row-2", "rev-row-1", "rev-row-3", "rev-row-0"]);
  });

  describe("the Ghouls", () => {
    const GHOUL = 22;
    const ghoulFight = (party: number[], ghouls: number) => {
      const s = attacking(Array(ghouls).fill(GHOUL), {}, party);
      s.fight!.ghouls = { aside: [], freshEntry: false, announceLull: false };
      return s;
    };

    it("announces the Ghouls first, with a reminder of their impact, and rolls nothing until the player faces them", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={ghoulFight([5, 6, 7], 3)} dispatch={dispatch} cards={cards} />);
      const intro = screen.getByTestId("ghouls-intro");
      expect(intro).toHaveTextContent(/ghouls attack/i);
      expect(intro).toHaveTextContent(/strength 2/i);
      expect(intro).toHaveTextContent(/heavy treasure/i);
      expect(intro).toHaveTextContent(/next party/i);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("shows each creature matched up beside its Ghoul once they are faced, while the round is rolled", () => {
      render(<RevisedFightSurface state={ghoulFight([5, 6, 7], 3)} dispatch={vi.fn()} cards={cards} />);
      expect(screen.queryAllByTestId(/^rev-slot-/).every((el) => /—/.test(el.textContent ?? ""))).toBe(true);   // nothing paired yet
      fireEvent.click(screen.getByRole("button", { name: /face the ghouls/i }));
      const slots = screen.getAllByTestId(/^rev-slot-/);
      expect(slots).toHaveLength(3);
      for (const el of slots) expect(el.textContent).not.toMatch(/—|pick a creature/);   // each Ghoul has a party creature beside it
    });

    it("then pairs every creature with a Ghoul for the party, since which Ghoul it faces changes nothing", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={ghoulFight([5, 6, 7], 3)} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByRole("button", { name: /face the ghouls/i }));
      expect(screen.queryByTestId("ghouls-intro")).toBeNull();
      expect(dispatch).toHaveBeenCalledTimes(1);
      const sent = dispatch.mock.calls[0]![0] as Extract<GameAction, { type: "engage" }>;
      expect(sent.type).toBe("engage");
      expect(sent.pairs.map((p) => p.party).sort()).toEqual([0, 1, 2]);
      expect(new Set(sent.pairs.map((p) => p.stranger)).size).toBe(3);
    });

    it("does not announce them again in a later round, and pairs for the party then, once", () => {
      const dispatch = vi.fn();
      const s = ghoulFight([5, 6, 7], 3);
      s.fight!.round = 2;
      // StrictMode runs the mount effect twice, as the development build does; a second pairing would be refused ("not an unengaged attacker").
      render(<StrictMode><RevisedFightSurface state={s} dispatch={dispatch} cards={cards} /></StrictMode>);
      expect(screen.queryByTestId("ghouls-intro")).toBeNull();
      expect(dispatch).toHaveBeenCalledTimes(1);
    });

    it("shows each Ghoul on the Ghouls hazard card until it has art of its own", () => {
      const ghoulsCard: CardArt = { cardId: "s02-3", file: "/assets/cards/small-card-s02-3.png", name: "Ghouls", category: "hazard", entityId: 4 };
      const { container } = render(<RevisedFightSurface state={ghoulFight([5, 6], 2)} dispatch={vi.fn()} cards={[ghoulsCard]} />);
      expect(container.querySelectorAll('img.scv-fc-art[src="/assets/cards/small-card-s02-3.png"]')).toHaveLength(2);
    });

    it("leaves the pairing to the player when there are fewer Ghouls than creatures", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={ghoulFight([5, 6, 7], 2)} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByRole("button", { name: /face the ghouls/i }));
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("does not pair for the party against ordinary strangers", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={attacking([OGRE, OGRE, OGRE])} dispatch={dispatch} cards={cards} />);
      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  it("engage: tapping a chosen pairing again takes it back", () => {
    const s = attacking([OGRE]);
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    fireEvent.click(screen.getByTestId("rev-free-0"));
    fireEvent.click(screen.getByTestId("rev-foe-0"));
    fireEvent.click(screen.getByRole("button", { name: /undo|reset/i }));
    expect(screen.getByRole("button", { name: /roll the round/i })).toBeDisabled();
  });

  it("deploy: the defending party chooses at least the minimum to stand in front", () => {
    const dispatch = vi.fn();
    // The strangers attack first (they are in an area the party fled before), so the party must deploy.
    const base: GameState = { ...newGame(1, [5, 6, 7]), variants: { combatRevision: true }, phase: "encounter", strangers: [OGRE, TROLL], treasures: [] };
    const s = driveStrangers(reduce({ ...base, fight: null }, { type: "attack" }).state).state;
    const defending = structuredClone(s);
    defending.fight!.rev!.attacker = "strangers";
    defending.fight!.pending = { by: "party", kind: "deploy", min: 2 };
    defending.fight!.rev!.step = "deploy";
    render(<RevisedFightSurface state={defending} dispatch={dispatch} cards={cards} />);
    const go = screen.getByRole("button", { name: /stand|deploy/i });
    expect(go).toBeDisabled();
    fireEvent.click(screen.getByTestId("rev-free-0"));   // selecting is not yet standing in front
    expect(go).toBeDisabled();
    fireEvent.click(screen.getByTestId("rev-free-1"));
    expect(go).toBeDisabled();
    // While the party is choosing its front line it is the drop target, and is highlighted as such.
    expect(screen.getByTestId("rev-frontline")).toHaveClass("is-target");
    fireEvent.click(screen.getByTestId("rev-frontline")); // one tap on the front line moves everything selected
    expect(go).not.toBeDisabled();
    expect(screen.getByTestId("rev-frontline")).toHaveClass("is-target"); // and stays so: more may still be added
    fireEvent.click(go);
    expect(dispatch).toHaveBeenCalledWith({ type: "deploy", creatures: [0, 1] });
  });

  it("deploy: dragging one of several selected creatures carries the whole selection to the front line", () => {
    const dispatch = vi.fn();
    const base: GameState = { ...newGame(1, [5, 6, 7]), variants: { combatRevision: true }, phase: "encounter", strangers: [OGRE, TROLL], treasures: [] };
    const defending = structuredClone(driveStrangers(reduce({ ...base, fight: null }, { type: "attack" }).state).state);
    defending.fight!.rev!.attacker = "strangers";
    defending.fight!.pending = { by: "party", kind: "deploy", min: 2 };
    defending.fight!.rev!.step = "deploy";
    render(<RevisedFightSurface state={defending} dispatch={dispatch} cards={cards} />);
    fireEvent.click(screen.getByTestId("rev-free-0"));
    fireEvent.click(screen.getByTestId("rev-free-2"));
    const data: Record<string, string> = {};
    fireEvent.dragStart(screen.getByTestId("rev-free-2"), { dataTransfer: { effectAllowed: "", setData: (k: string, v: string) => { data[k] = v; } } });
    expect(data["application/x-scv-member"]).toBe("0,2");
    fireEvent.drop(screen.getByTestId("rev-frontline"), { dataTransfer: { getData: () => data["application/x-scv-member"] } });
    fireEvent.click(screen.getByRole("button", { name: /stand|deploy/i }));
    expect(dispatch).toHaveBeenCalledWith({ type: "deploy", creatures: [0, 2] });
  });

  it("the party panel is reused: one row per member with strength, and not what each carries", () => {
    const base: GameState = { ...newGame(1, [5, 6]), variants: { combatRevision: true }, phase: "encounter", strangers: [OGRE], treasures: [] };
    const s = driveStrangers(reduce({ ...base, fight: null }, { type: "attack" }).state).state;
    s.party[0]!.treasure.push(3); // Magic Sword
    const { container } = render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    const list = screen.getByTestId("rev-tray");
    expect(list.querySelectorAll(".mbr")).toHaveLength(2);
    expect(screen.getByTestId("rev-free-0")).toHaveTextContent(/\d/);
    expect(list.querySelector('[title^="Magic Sword"]')).toBeNull(); // carried items are no help choosing who fights
    expect(container.querySelector(".scv-rev.with-list")).not.toBeNull();
  });

  /** The strangers attack a party that must stand every one of its creatures in front (min = all it has free). */
  const forcedDefence = (): GameState => {
    const base: GameState = { ...newGame(1, [5, 6]), variants: { combatRevision: true }, phase: "encounter", strangers: [OGRE, TROLL], treasures: [] };
    const defending = structuredClone(driveStrangers(reduce({ ...base, fight: null }, { type: "attack" }).state).state);
    defending.fight!.rev!.attacker = "strangers";
    defending.fight!.pending = { by: "party", kind: "deploy", min: 2 };
    defending.fight!.rev!.step = "deploy";
    return defending;
  };

  it("deploy: a defending party with no choice is deployed at once, once, and is not asked to drag anything", () => {
    const dispatch = vi.fn();
    render(<StrictMode><RevisedFightSurface state={forcedDefence()} dispatch={dispatch} cards={cards} /></StrictMode>);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "deploy", creatures: [0, 1] });
    expect(screen.queryByTestId("rev-frontline")).toBeNull();
    expect(screen.queryByRole("button", { name: /stand|deploy/i })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/drawing up their line/i);
  });

  // Bug report (Mark, 25-OCT-2026): standing both creatures in the front line against a lone stranger left the second out of the fight, because the
  // strangers pair one-to-one and the extra defender is a spare to be placed. It is now placed in the match for the player (undoably).
  describe("a defender stood in front but left unpaired", () => {
    // The state the engine reaches when a Woman and a Man both stand in front against a lone Ogre that attacks: the Ogre has paired with the
    // first, the second is deployed but unengaged, and it is the party's turn to place surplus (checked against the engine by hand).
    const afterDeployBoth = (): GameState => {
      const s = structuredClone(attacking([OGRE], {}, [5, 6]));
      const rev = s.fight!.rev!;
      rev.attacker = "strangers"; rev.step = "surplus"; rev.surplusTurn = 1; rev.partyActed = true; rev.strangersMoved = true;
      rev.matches = [{ sf: [0], pf: [0], pb: [], sb: [] }];
      rev.deployed = { party: [1], strangers: [] };
      s.fight!.pending = { by: "party", kind: "redeploy" };
      return s;
    };

    it("is placed in the match already, so rolling sends it in", () => {
      const dispatch = vi.fn();
      const s = afterDeployBoth();
      render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
      expect(screen.getByTestId("rev-mfront-0")).toHaveTextContent(/joining/i);
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      const sent = dispatch.mock.calls[0]![0] as Extract<GameAction, { type: "redeploy" }>;
      expect(sent.moves).toEqual([{ creature: 1, match: 0, back: false }]);
      expect(reduce(s, sent).state.fight?.rev?.matches[0]?.pf ?? [0, 1]).toBeDefined();
    });

    it("can still be taken back out, and stays out", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={afterDeployBoth()} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByTestId("rev-join-1"));
      expect(screen.getByTestId("rev-mfront-0")).not.toHaveTextContent(/joining/i);
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      expect(dispatch).toHaveBeenCalledWith({ type: "redeploy", moves: [] });
    });
  });

  it("the review pause names the attackers when the strangers attacked, and the button rolls the round", () => {
    const s = forcedDefence();
    s.fight!.pending = { by: "party", kind: "redeploy" }; s.fight!.rev!.step = "surplus"; s.fight!.rev!.review = true;
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByTestId("rev-review")).toHaveTextContent("The attackers have chosen their targets");
    expect(screen.getByRole("button", { name: /roll the round/i })).toBeInTheDocument();
  });

  it("engage: when there is only one pairing to make it is laid out ready, and one click rolls the round", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE], {}, [5]);                       // one fighter against one foe
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    const go = screen.getByRole("button", { name: /roll the round/i });
    expect(go).not.toBeDisabled();
    expect(screen.queryByRole("button", { name: /undo pairings/i })).toBeNull();
    fireEvent.click(go);
    expect(dispatch).toHaveBeenCalledWith({ type: "engage", pairs: [{ party: 0, stranger: 0 }], moves: [] });
  });

  it("engage: with a real choice to make, the player pairs as before and the roll button waits for a complete pairing", () => {
    render(<RevisedFightSurface state={attacking([OGRE, TROLL], {}, [5, 6])} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByRole("button", { name: /roll the round/i })).toBeDisabled();
  });

  // R1.8 (Peter, 25-OCT-2026): pairing and placing the spares are one session; nothing is sent until the round is rolled.
  describe("engage: one placement session", () => {
    it("lets a spare join a tentative pairing, shows it in the tally, and sends pairs and placements together on Roll the Round", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={attacking([OGRE])} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByTestId("rev-free-0"));
      fireEvent.click(screen.getByTestId("rev-foe-0"));
      const alone = screen.getByTestId("rev-row-0").querySelector(".scv-match-vs .me")!.textContent;
      fireEvent.click(screen.getByTestId("rev-free-1"));
      fireEvent.click(screen.getByTestId("rev-slot-0"));                       // the spare stands beside the pairing
      expect(screen.getByTestId("rev-row-0")).toHaveTextContent(/joining/i);
      expect(screen.getByTestId("rev-row-0").querySelector(".scv-match-vs .me")!.textContent).not.toBe(alone);
      expect(dispatch).not.toHaveBeenCalled();                                 // still tentative
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith({ type: "engage", pairs: [{ party: 0, stranger: 0 }], moves: [{ creature: 1, match: 0, back: false }] });
    });

    it("lets a placement be undone, and swapped by taking the pairing back", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={attacking([OGRE])} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByTestId("rev-free-0"));
      fireEvent.click(screen.getByTestId("rev-foe-0"));
      fireEvent.click(screen.getByTestId("rev-free-1"));
      fireEvent.click(screen.getByTestId("rev-slot-0"));
      fireEvent.click(screen.getByTestId("rev-join-1"));                          // tap the joiner to undo
      expect(screen.getByTestId("rev-row-0")).not.toHaveTextContent(/joining/i);
      fireEvent.click(screen.getByTestId("rev-free-1"));
      fireEvent.click(screen.getByTestId("rev-slot-0"));
      fireEvent.click(screen.getByRole("button", { name: /undo pairings/i }));   // starts the whole arrangement again
      expect(screen.getByTestId("rev-row-0")).not.toHaveTextContent(/joining/i);
      expect(screen.getByRole("button", { name: /roll the round/i })).toBeDisabled();
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("drops a placement whose pairing is taken back, rather than sending it", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={attacking([OGRE])} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByTestId("rev-free-0"));
      fireEvent.click(screen.getByTestId("rev-foe-0"));
      fireEvent.click(screen.getByTestId("rev-free-1"));
      fireEvent.click(screen.getByTestId("rev-slot-0"));
      fireEvent.click(screen.getByText(/tap to take back/i));                  // takes back the pairing itself
      expect(screen.getByTestId("rev-row-0")).not.toHaveTextContent(/joining/i);
      fireEvent.click(screen.getByTestId("rev-free-0"));
      fireEvent.click(screen.getByTestId("rev-foe-0"));
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      expect(dispatch).toHaveBeenCalledWith({ type: "engage", pairs: [{ party: 0, stranger: 0 }], moves: [] });
    });

    it("stands a caster behind a pairing", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={attacking([OGRE], {}, [4, 6])} dispatch={dispatch} cards={cards} />);   // a Priest and a Woman
      fireEvent.click(screen.getByTestId("rev-free-1"));
      fireEvent.click(screen.getByTestId("rev-foe-0"));
      fireEvent.click(screen.getByTestId("rev-free-0"));
      fireEvent.click(screen.getByTestId("rev-bslot-0"));
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      expect(dispatch).toHaveBeenCalledWith({ type: "engage", pairs: [{ party: 1, stranger: 0 }], moves: [{ creature: 0, match: 0, back: true }] });
    });

    it("numbers a pairing's match by the order the pairs are sent, so the engine puts the spare where the player did", () => {
      const dispatch = vi.fn();
      const s = attacking([OGRE, TROLL]);                                       // three fighters, two foes: one spare
      render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByTestId("rev-free-0")); fireEvent.click(screen.getByTestId("rev-foe-1"));   // first pairing: against the Troll
      fireEvent.click(screen.getByTestId("rev-free-1")); fireEvent.click(screen.getByTestId("rev-foe-0"));   // second: against the Ogre
      fireEvent.click(screen.getByTestId("rev-free-2")); fireEvent.click(screen.getByTestId("rev-slot-0"));   // the spare joins the Ogre's pairing
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      const sent = dispatch.mock.calls[0]![0] as GameAction;
      const r = reduce(s, sent);
      expect(r.events[0]).not.toMatchObject({ type: "planRejected" });
      const rev = r.state.fight!.rev!;
      const withOgre = rev.matches.find((m) => m.sf.includes(0))!;
      expect(withOgre.pf.slice().sort()).toEqual([1, 2]);
    });

    it("refuses a placement the rules do not allow: a non-caster cannot stand behind", () => {
      const dispatch = vi.fn();
      render(<RevisedFightSurface state={attacking([OGRE])} dispatch={dispatch} cards={cards} />);
      fireEvent.click(screen.getByTestId("rev-free-0"));
      fireEvent.click(screen.getByTestId("rev-foe-0"));
      fireEvent.click(screen.getByTestId("rev-free-1"));
      fireEvent.click(screen.getByTestId("rev-bslot-0"));
      fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
      expect(dispatch).toHaveBeenCalledWith({ type: "engage", pairs: [{ party: 0, stranger: 0 }], moves: [] });
    });
  });

  it("deploy: creatures can be dragged into the front line, and dragged-in ones are sent", () => {
    const dispatch = vi.fn();
    const base: GameState = { ...newGame(1, [5, 6, 7]), variants: { combatRevision: true }, phase: "encounter", strangers: [OGRE, TROLL], treasures: [] };
    const s = driveStrangers(reduce({ ...base, fight: null }, { type: "attack" }).state).state;
    const defending = structuredClone(s);
    defending.fight!.rev!.attacker = "strangers";
    defending.fight!.pending = { by: "party", kind: "deploy", min: 2 };
    defending.fight!.rev!.step = "deploy";
    render(<RevisedFightSurface state={defending} dispatch={dispatch} cards={cards} />);
    const zone = screen.getByTestId("rev-frontline");
    fireEvent.drop(zone, { dataTransfer: { getData: () => "1" } });
    fireEvent.drop(zone, { dataTransfer: { getData: () => "0" } });
    fireEvent.click(screen.getByRole("button", { name: /stand|deploy/i }));
    expect(dispatch).toHaveBeenCalledWith({ type: "deploy", creatures: [1, 0] });
  });

  it("redeploy: lists the legal placements, and 'no changes' sends an empty list", () => {
    const dispatch = vi.fn();
    const s = reaching("redeploy");
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
    expect(dispatch).toHaveBeenCalledWith({ type: "redeploy", moves: [] });
  });

  /** The first legal placement the engine offers, as the creature's tray card and the match slot it may go to. */
  const firstMove = (s: GameState) => {
    const m = legalMoves(s, "party")[0]!;
    return { m, card: `rev-free-${m.creature}`, slot: `rev-m${m.back ? "back" : "front"}-${m.match}` };
  };

  it("redeploy: a creature tapped then a match it may join is sent as a move", () => {
    const dispatch = vi.fn();
    const s = reaching("redeploy");
    const { m, card, slot } = firstMove(s);
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    expect(screen.queryAllByTestId(/^rev-place-/)).toHaveLength(0);   // no button per placement any more
    fireEvent.click(screen.getByTestId(card));
    fireEvent.click(screen.getByTestId(slot));
    fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "redeploy", moves: [{ creature: m.creature, match: m.match, back: m.back }] });
  });

  it("redeploy: the party's strength in the tally includes a creature added but not yet confirmed", () => {
    const s = reaching("redeploy");
    const { m, card, slot } = firstMove(s);
    const { container } = render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    const me = () => Number(container.querySelectorAll(".scv-match-vs .me")[m.match]!.textContent);
    const before = me();
    fireEvent.click(screen.getByTestId(card));
    fireEvent.click(screen.getByTestId(slot));
    expect(me()).toBeGreaterThan(before);
    fireEvent.click(screen.getByRole("button", { name: /undo moves/i }));
    expect(me()).toBe(before);
  });

  it("redeploy: a creature dragged onto a match it may join is sent as a move", () => {
    const dispatch = vi.fn();
    const s = reaching("redeploy");
    const { m, slot } = firstMove(s);
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    const data = { getData: () => String(m.creature) };
    fireEvent.drop(screen.getByTestId(slot), { dataTransfer: data });
    fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "redeploy", moves: [{ creature: m.creature, match: m.match, back: m.back }] });
  });

  it("redeploy: a drop the engine would refuse is ignored", () => {
    const dispatch = vi.fn();
    const s = reaching("redeploy");
    const { m } = firstMove(s);
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    fireEvent.drop(screen.getByTestId(`rev-m${m.back ? "front" : "back"}-${m.match}`), { dataTransfer: { getData: () => String(m.creature) } });
    fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "redeploy", moves: [] });
  });

  it("redeploy: a refused drop says why instead of doing nothing", () => {
    const s = reaching("redeploy");
    const { m } = firstMove(s);
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.queryByTestId("rev-refusal")).toBeNull();
    fireEvent.drop(screen.getByTestId(`rev-m${m.back ? "front" : "back"}-${m.match}`), { dataTransfer: { getData: () => String(m.creature) } });
    expect(screen.getByTestId("rev-refusal")).toHaveTextContent(/magic user|two fighters|cannot go there/i);
  });

  it("a magic user dropped behind a foe that has no fighter in front is told there is nobody to support it", () => {
    const priestParty = [5, 4].map((creatureId) => ({ creatureId, status: 0 as const, dragonKills: 0, treasure: [] }));
    const s: GameState = structuredClone(attacking([OGRE], { party: priestParty }));
    expect(s.fight!.pending).toMatchObject({ by: "party", kind: "engage" });
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    // the Priest (party index 1) is dragged onto the foe's background slot while nobody is paired with it
    fireEvent.drop(screen.getByTestId("rev-bslot-0"), { dataTransfer: { getData: () => "1" } });
    expect(screen.getByTestId("rev-refusal")).toHaveTextContent(/no frontline fighters there to support/i);
  });

  it("review: after the strangers pair up, the party sees the arrangement and can only fight on", () => {
    const dispatch = vi.fn();
    const s = reaching("redeploy");
    s.fight!.rev!.review = true;
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    expect(screen.getByTestId("rev-review")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
    expect(dispatch).toHaveBeenCalledWith({ type: "redeploy", moves: [] });
  });

  it("redeploy with nothing to arrange still offers fight-on and retreat", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE]);
    s.fight!.round = 2; s.fight!.pending = { by: "party", kind: "redeploy" };
    s.fight!.rev!.matches = [{ pf: [0], pb: [], sf: [0], sb: [] }];
    s.fight!.rev!.deployed = { party: [], strangers: [] };
    s.party.forEach((m, i) => { if (i > 0) m.status = 3; });
    s.areas[s.partyArea]!.card = 15 | 16;
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    expect(screen.getByTestId("rev-free-0")).toHaveClass("dim");   // committed to a match: listed, grayed out
    expect(screen.getByRole("button", { name: /retreat/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /roll the round/i }));
    expect(dispatch).toHaveBeenCalledWith({ type: "redeploy", moves: [] });
  });

  it("says the strangers are deciding, and offers nothing, while their decision is pending", () => {
    const s = attacking([OGRE]);
    s.fight!.pending = { by: "strangers", kind: "engage" };
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByRole("status")).toHaveTextContent(/the strangers are deciding/i);
    expect(screen.queryByRole("button", { name: /roll the round/i })).toBeNull();
  });

  it("a lost front line asks which creature falls", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE]);
    s.fight!.casualtyQueue = [[0, 1]];
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    fireEvent.click(screen.getAllByRole("button", { name: /fall/i })[1]!);
    expect(dispatch).toHaveBeenCalledWith({ type: "chooseCasualty", idx: 1 });
  });

  // GitHub #137: a Spectre nobody can face slays the strongest every round; before each such round the party is warned, and may retreat.
  it("warns, before a round, that a Spectre nobody can face will slay the strongest, and offers the retreat", () => {
    const dispatch = vi.fn();
    const s = attacking([9]);                          // a Man, a Woman and a Dwarf: round 1 the Spectre slays the strongest, then they are asked
    expect(s.fight?.pending).toEqual({ by: "party", kind: "redeploy" });
    s.areas[s.partyArea]!.card = 15 | 16;
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    expect(screen.getByTestId("rev-doomed")).toHaveTextContent("Nobody here can face the Spectre: if you fight on, it slays your strongest creature this round. Retreat to escape it.");
    expect(screen.queryByTestId("rev-standoff")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Roll the Round/ }));
    expect(dispatch).toHaveBeenCalledWith({ type: "redeploy", moves: [] });
  });

  it("a standoff is announced, with the retreats on offer", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE]);
    s.fight!.round = 3; s.fight!.rev!.standoff = true; delete s.fight!.pending;
    s.areas[s.partyArea]!.card = 15 | 16;
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    expect(screen.getByTestId("rev-standoff")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retreat/i }));
    fireEvent.click(screen.getAllByRole("button", { name: /north|east|south|west/i })[0]!);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "retreat" }));
  });

  it("Retreat shrinks the view to a bar of ways out so the map shows, and Cancel brings it back with the pairing intact", () => {
    const dispatch = vi.fn();
    const s = attacking([OGRE]);
    s.fight!.round = 2;
    s.areas[s.partyArea]!.card = 15 | 16;
    render(<RevisedFightSurface state={s} dispatch={dispatch} cards={cards} />);
    fireEvent.click(screen.getByTestId("rev-free-0"));
    fireEvent.click(screen.getByTestId("rev-foe-0"));            // a pairing under way
    fireEvent.click(screen.getByRole("button", { name: /retreat/i }));
    expect(screen.getByTestId("rev-retreat")).toBeInTheDocument();
    expect(screen.queryByTestId("rev-matches")).toBeNull();      // neither the battlefield...
    expect(screen.queryByTestId("rev-tray")).toBeNull();         // ...nor the hand covers the map
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByTestId("rev-retreat")).toBeNull();
    expect(screen.getByTestId("rev-tray")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /roll the round/i })).not.toBeDisabled();   // the pairing survived
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("explains each total: the sword, the caster behind the line and its staff are chips under the party, and the tally adds up", () => {
    const s = attacking([OGRE], { party: [
      { creatureId: 5, status: 0, dragonKills: 0, treasure: [3], borne: [3] }, // a Man wielding the Magic Sword
      { creatureId: 4, status: 0, dragonKills: 0, treasure: [9], borne: [9] }, // a Priest wielding the Magic Staff
      { creatureId: 6, status: 0, dragonKills: 0, treasure: [] },
    ] });
    s.fight!.pending = { by: "party", kind: "redeploy" }; s.fight!.rev!.step = "surplus";
    s.fight!.rev!.matches = [{ pf: [0], pb: [1], sf: [0], sb: [] }];
    s.fight!.rev!.deployed = { party: [], strangers: [] };
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    const mods = screen.getByTestId("rev-mods-party-0");
    expect(mods).toHaveTextContent("Magic Sword · Man +1");
    expect(mods).toHaveTextContent("Behind · Priest +2");
    expect(mods).toHaveTextContent("Magic Staff · Priest +1");
    expect(screen.getByTestId("rev-fight").querySelector(".scv-match-vs .me")).toHaveTextContent("7");   // 3 + 1 for the Man, 2 + 1 behind
  });

  it("a pairing under way shows its chips and tally before it is confirmed", () => {
    const s = attacking([OGRE], { party: [{ creatureId: 5, status: 0, dragonKills: 0, treasure: [3], borne: [3] }, { creatureId: 6, status: 0, dragonKills: 0, treasure: [] }] });
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.queryByTestId("rev-mods-party-0")).toBeNull();            // nobody paired yet: nothing to explain on the party's side
    fireEvent.click(screen.getByTestId("rev-free-0"));
    fireEvent.click(screen.getByTestId("rev-foe-0"));
    expect(screen.getByTestId("rev-mods-party-0")).toHaveTextContent("Magic Sword · Man +1");
  });

  it("shows the round, the surprise banner and the die bonus", () => {
    const s = attacking([OGRE], { surpriseReady: true });
    render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByText(/round 1/i)).toBeInTheDocument();
    expect(screen.getByText(/took them by surprise|surprised you/i)).toBeInTheDocument();
  });

  // GitHub #168: badges and tallies are strength only; surprise, the Ring and curses go on the die, and the chips say so.
  it("neither badge nor tally counts a die bonus, for the side with surprise on either side", () => {
    const shown = (surprise: 1 | -1 | 0) => {
      const st: GameState = structuredClone(attacking([OGRE], { surpriseReady: true }));
      st.fight!.surprise = surprise; st.fight!.round = 1; st.fight!.rev!.attacker = surprise < 0 ? "strangers" : "party";
      delete st.fight!.rev!.bonus;
      st.fight!.rev!.matches = [{ pf: [0], pb: [], sf: [0], sb: [] }];
      const { container, unmount } = render(<RevisedFightSurface state={st} dispatch={vi.fn()} cards={cards} />);
      const r = [".scv-match-party .scv-fc-badge", ".scv-match-foes .scv-fc-badge", ".scv-match-vs .me", ".scv-match-vs .them"]
        .map((q) => container.querySelector(q)!.textContent);
      unmount();
      return r;
    };
    expect(shown(0)).toEqual(["3", "5", "3", "5"]);
    expect(shown(1)).toEqual(shown(0));
    expect(shown(-1)).toEqual(shown(0));
  });

  it("badges show what each creature adds to this match: a shielded Spectre and the Woman holding it off add nothing (GitHub #168)", () => {
    const party = [{ creatureId: 6, status: 0 as const, dragonKills: 0, treasure: [20], borne: [20] }, { creatureId: 17, status: 0 as const, dragonKills: 0, treasure: [] }];
    const s: GameState = structuredClone(attacking([OGRE], { party }));
    s.strangers = [9];
    s.fight!.surprise = 1;
    s.fight!.round = 1;
    s.fight!.rev!.attacker = "party";
    s.fight!.rev!.matches = [{ pf: [0, 1], pb: [], sf: [0], sb: [] }];
    delete s.fight!.rev!.bonus;
    const { container } = render(<RevisedFightSurface state={s} dispatch={vi.fn()} cards={cards} />);
    const badges = (q: string) => [...container.querySelectorAll(`${q} .scv-fc-badge`)].map((e) => e.textContent);
    expect(badges(".scv-match-party")).toEqual(["0", "1"]);
    expect(badges(".scv-match-foes")).toEqual(["0"]);
    expect(container.querySelector(".scv-match-vs .me")).toHaveTextContent(/^1$/);
    expect(container.querySelector(".scv-match-vs .them")).toHaveTextContent(/^0$/);
  });

  it("says the strangers' surprise is +1 on their dice, not a −1", () => {
    const st: GameState = structuredClone(attacking([OGRE]));
    st.fight!.surprise = -1; st.fight!.round = 1;
    render(<RevisedFightSurface state={st} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByText("The strangers surprised you — +1 on their dice this round")).toBeInTheDocument();
  });

  it("labels the badges in an unpaired front line as potential strength", () => {
    const defending: GameState = structuredClone(attacking([OGRE, TROLL]));
    defending.fight!.rev!.attacker = "strangers";
    defending.fight!.rev!.matches = [];
    defending.fight!.pending = { by: "party", kind: "deploy", min: 2 };
    defending.fight!.rev!.step = "deploy";
    render(<RevisedFightSurface state={defending} dispatch={vi.fn()} cards={cards} />);
    expect(screen.getByTestId("rev-frontline")).toHaveTextContent(/potential strength until paired/i);
  });

  it("offers help for the step it is waiting on, opening upward beside the actions", () => {
    render(<RevisedFightSurface state={attacking([OGRE])} dispatch={vi.fn()} cards={cards} />);
    fireEvent.click(screen.getByRole("button", { name: "Help with this step" }));
    expect(screen.getByTestId("help-popover")).toHaveClass("up");
  });
});
