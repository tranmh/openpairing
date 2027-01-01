/**
 * Double elimination for the view (docs/plans/double-elimination.md): the
 * rounds to come as drawn are the rounds the generator pairs, for every size of
 * the field, both starts; the places still open say where their player comes
 * from; both brackets and the grand final stand in one drawing.
 */
import { generateBracketFromPlayerIds, generateKoRoundPairings } from "../bracket";
import { boxSize, DIAGRAM } from "../diagram-layout";
import { doubleTreeLayout } from "../double-elim-layout";
import { bracketView, type BracketView, type MatchViewRound, type MatchViewSide } from "../match-view";
import { loserBracketHistory, planDoubleElimRounds, type PrevDoubleElimRound } from "../round-dispatch";
import { knockoutFinalTable } from "../final-table";
import type { KoBracketSlot } from "../types";

type Rounds = (Omit<MatchViewRound, "games"> & { games: Game[] })[];
interface Game {
  id: string;
  boardNumber: number;
  result: string;
  koBracketSlot: number;
  koMatchNumber: number;
  white: MatchViewSide;
  black: MatchViewSide | null;
}

const side = (id: string) => ({ id, name: id, seed: 0 });
let dropTogether = false;
const options = (reset = false) => ({ dropTogether, koTotalRounds: null, doubleElimination: true, thirdPlaceMatch: false, grandFinalMode: reset ? ("BRACKET_RESET" as const) : ("SINGLE_FINAL" as const) });

/** A bracket played with the generator's planner; `winner` picks each match. `seen` gets the rounds before every new step. */
function tournament(upper: string[], lower: string[], winner: (a: string, b: string) => string, seen: (rounds: Rounds, planned: { bracketType: string; roundIndex: number; slots: KoBracketSlot[] }[]) => void = () => {}) {
  const rounds: Rounds = [];
  const split = lower.length > 0;
  const pair = (type: string, index: number, slots: KoBracketSlot[]) => {
    const n = rounds.length + 1;
    rounds.push({
      roundNumber: n, status: "PAIRED", koBracketType: type, koRoundIndex: index, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null,
      games: generateKoRoundPairings(slots, 1).matches.map((m, i) => ({
        id: `${n}-${i}`, boardNumber: i + 1, result: m.blackPlayerId === null ? "BYE" : "NOT_PLAYED", koBracketSlot: m.slotNumber, koMatchNumber: 1,
        white: side(m.whitePlayerId), black: m.blackPlayerId === null ? null : side(m.blackPlayerId),
      })),
    });
  };
  const play = () => {
    for (const r of rounds) for (const g of r.games) if (g.black && g.result === "NOT_PLAYED") g.result = winner(g.white.id, g.black.id) === g.white.id ? "WHITE_WIN" : "BLACK_WIN";
  };
  const last = (type: string): PrevDoubleElimRound | null => {
    const r = rounds.findLast((x) => x.koBracketType === type);
    if (!r) return null;
    return {
      bracketType: type as "WINNER", roundIndex: r.koRoundIndex!,
      matchResults: r.games.flatMap((g) => (g.black ? [{ slotNumber: g.koBracketSlot, playerAId: g.white.id, playerBId: g.black.id, playerAScore: g.result === "WHITE_WIN" ? 1 : 0, playerBScore: g.result === "WHITE_WIN" ? 0 : 1 }] : [])),
      byeSlots: r.games.flatMap((g) => (g.black ? [] : [{ slotNumber: g.koBracketSlot, playerId: g.white.id }])),
    };
  };
  pair("WINNER", 0, generateBracketFromPlayerIds(upper));
  if (split) pair("LOSER", 0, generateBracketFromPlayerIds(lower));
  const start = structuredClone(rounds);
  for (let i = 0; i < 40; i++) {
    play();
    if (rounds.at(-1)!.koBracketType === "GRAND_FINAL") return { start, rounds };
    const rows = rounds.filter((r) => r.koBracketType === "LOSER").flatMap((r) => r.games.map((g) => ({ roundNumber: r.roundNumber, white: g.white.id, black: g.black?.id ?? null })));
    const plan = planDoubleElimRounds(last("WINNER")!, last("LOSER"), { ...loserBracketHistory(rows, split, dropTogether), splitStart: split, dropTogether });
    seen(rounds, plan.rounds);
    for (const r of plan.rounds) pair(r.bracketType, r.roundIndex, r.slots);
  }
  throw new Error("no grand final");
}

const names = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const columnsOf = (view: BracketView, kind: string) => view.sections.find((s) => s.kind === kind)?.columns ?? [];
/** The columns as text: a player, or where they come from. */
const text = (view: BracketView, kind: string) =>
  columnsOf(view, kind).map((c) =>
    c.matches.map((m) => {
      const place = (i: 0 | 1) => (i === 0 ? m.a : m.b)?.name ?? (m.from?.[i] ? `${m.from[i]!.outcome === "loser" ? "L" : "W"}(${m.from[i]!.bracket[0]}${m.from[i]!.round}${m.from[i]!.match ? `.${m.from[i]!.match}` : ""})` : "?");
      return m.bye ? `${place(0)} bye` : `${place(0)}-${place(1)}`;
    }),
  );

describe("the rounds to come", () => {
  it("8 players, all in the upper bracket, before the first result", () => {
    const { start } = tournament(names(8, ""), [], (a) => a);
    const view = bracketView(start, options());
    expect(text(view, "WINNER")).toEqual([["1-8", "4-5", "2-7", "3-6"], ["W(W1.1)-W(W1.2)", "W(W1.3)-W(W1.4)"], ["W(W2.1)-W(W2.2)"]]);
    expect(text(view, "LOSER")).toMatchObject([
      ["L(W1.1)-L(W1.2)", "L(W1.3)-L(W1.4)"],
      [expect.stringMatching(/W\(L1\.1\)/), expect.stringMatching(/W\(L1\.2\)/)],
      ["W(L2.1)-W(L2.2)"],
      [expect.stringMatching(/L\(W3\)/)],
    ]);
    expect(text(view, "GRAND_FINAL")).toEqual([["W(W3)-W(L4)"]]);
    expect(view.double).toEqual({ loserRounds: 4, splitStart: false });
  });

  it("the example of the brief: four start above, four below", () => {
    // Seeded A, C, D, B above and E, G, H, F below; the first named wins.
    const order = "CEAGBDFH";
    const wins: Record<string, string> = { "A-B": "A", "C-D": "C", "A-C": "C", "E-F": "E", "G-H": "G", "B-E": "E", "D-G": "G", "E-G": "E", "A-E": "E", "C-E": "C" };
    const { rounds } = tournament(["A", "C", "D", "B"], ["E", "G", "H", "F"], (a, b) => wins[[a, b].sort().join("-")] ?? `unexpected ${a}-${b} (${order})`);
    const pairs = (kind: string) => text(bracketView(rounds, options()), kind).map((c) => c.map((m) => m.split("-").sort().join("-")));
    expect(pairs("WINNER")).toEqual([["A-B", "C-D"], ["A-C"]]);
    expect(pairs("LOSER").map((c) => [...c].sort())).toEqual([["E-F", "G-H"], ["B-E", "D-G"], ["E-G"], ["A-E"]]);
    expect(pairs("GRAND_FINAL")).toEqual([["C-E"]]);
    const places = knockoutFinalTable(rounds, options())!.map((p) => `${p.from}${p.to ? `-${p.to}` : ""} ${p.name}`);
    expect(places.slice(0, 4)).toEqual(["1 C", "2 E", "3 A", "4 G"]);
    expect(places.slice(4, 6).sort()).toEqual(["5-6 B", "5-6 D"]);
    expect(places.slice(6).sort()).toEqual(["7-8 F", "7-8 H"]);
  });

  it.each([false, true])("every size: what is drawn is what gets paired (losers enter together: %s)", (together) => {
    dropTogether = together;
    onTestFinished(() => void (dropTogether = false));
    let seed = 7;
    const random = (a: string, b: string) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % 3 === 0 ? b : a;
    };
    for (let u = 2; u <= 17; u++) {
      for (const l of [0, 2, 3, 4, 5, u - 1, u, u + 3]) {
        if (l === 1 || (l === 0 && u < 3)) continue;
        const at = `${u} above, ${l} below`;
        const { start, rounds } = tournament(names(u, "u"), l ? names(l, "l") : [], random, (before, planned) => {
          const view = bracketView(before, options());
          for (const r of planned) {
            const shown = columnsOf(view, r.bracketType === "GRAND_FINAL" ? "GRAND_FINAL" : r.bracketType).find((c) => c.koRoundIndex === r.roundIndex);
            for (const m of generateKoRoundPairings(r.slots, 1).matches) {
              const box = shown?.matches.find((x) => x.slot === m.slotNumber);
              // A dropper waiting in the lower bracket has no box.
              if (m.blackPlayerId === null && !box) continue;
              expect([box?.a?.id, box?.b?.id ?? null], `${at}, ${r.bracketType} ${r.roundIndex + 1}`).toEqual([m.whitePlayerId, m.blackPlayerId]);
            }
          }
        });
        const played = rounds.filter((r) => r.koBracketType === "LOSER").length;
        const drawn = bracketView(start, options());
        expect(drawn.double?.loserRounds, at).toBe(played);
        expect(knockoutFinalTable(rounds, options()), at).toHaveLength(u + l);
      }
    }
  }, 60_000);

  it("the rematch is drawn until it is clear nobody needs it", () => {
    const upperWins = tournament(names(4, ""), [], (a, b) => (Number(a) < Number(b) ? a : b));
    expect(text(bracketView(upperWins.start, options(true)), "GRAND_FINAL")).toEqual([["W(W2)-W(L2)"], ["?-?"]]);
    expect(text(bracketView(upperWins.rounds, options(true)), "GRAND_FINAL")).toEqual([["1-2"]]);
    const seen: Record<string, number> = {};
    const lowerWins = tournament(names(4, ""), [], (a, b) => {
      const key = [a, b].sort().join("-");
      seen[key] = (seen[key] ?? 0) + 1;
      const better = Number(a) < Number(b) ? a : b;
      return seen[key] === 2 && key === "1-2" ? (better === a ? b : a) : better;
    });
    const view = bracketView(lowerWins.rounds, options(true));
    expect(text(view, "GRAND_FINAL")).toEqual([["1-2"], ["1-2"]]);
    expect(knockoutFinalTable(lowerWins.rounds, options(true))).toBeNull();
    expect(knockoutFinalTable(lowerWins.rounds, options(false))![0].name).toBe("2");
  });
});

describe("the drawing", () => {
  const view = (u: number, l: number) => bracketView(tournament(names(u, "u"), l ? names(l, "l") : [], (a) => a).start, options());

  it("upper bracket on top, dotted line, lower bracket, the grand final rightmost between both finals", () => {
    for (const [u, l] of [[8, 0], [4, 4], [6, 0], [12, 0], [16, 16]]) {
      const bracket = view(u, l);
      const layout = doubleTreeLayout(bracket, { box: boxSize([]) });
      const boxes = layout.columns.flatMap((c) => c.matches.map((m) => ({ type: c.koBracketType, x: m.x, y: m.y })));
      const of = (type: string) => boxes.filter((b) => b.type === type);
      expect(Math.max(...of("WINNER").map((b) => b.y + DIAGRAM.boxHeight))).toBeLessThan(layout.dividerY!);
      expect(Math.min(...of("LOSER").map((b) => b.y))).toBeGreaterThan(layout.dividerY!);
      const [final] = of("GRAND_FINAL");
      expect(final.x).toBeGreaterThan(Math.max(...boxes.filter((b) => b !== final).map((b) => b.x)));
      expect(final.y).toBe((of("WINNER").at(-1)!.y + of("LOSER").at(-1)!.y) / 2);
      for (const a of boxes) for (const b of boxes) if (a !== b && a.x === b.x) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(DIAGRAM.boxHeight);
      expect(layout.headings.map((h) => h.kind)).toEqual(["WINNER", "LOSER"]);
      // Two lines end in the grand final.
      const target = `V${final.y + DIAGRAM.boxHeight / 2}H${final.x + DIAGRAM.boardWidth}`;
      expect(layout.lines.filter((d) => d.endsWith(target))).toHaveLength(2);
    }
  });

  it("rounds left out: the lines go on to the next round on show", () => {
    const layout = doubleTreeLayout(view(8, 0), { hidden: new Set(["WINNER-0", "LOSER-3"]), box: boxSize([]) });
    expect(layout.columns.map((c) => c.key.replace(/-left$/, ""))).toEqual(["WINNER-1", "WINNER-2", "LOSER-0", "LOSER-1", "LOSER-2", "GRAND_FINAL-0"]);
    const lowerOnly = doubleTreeLayout(view(8, 0), { hidden: new Set(["WINNER-0", "WINNER-1", "WINNER-2"]), box: boxSize([]) });
    expect(lowerOnly.dividerY).toBeNull();
    expect(lowerOnly.headings.map((h) => h.kind)).toEqual(["LOSER"]);
  });
});

describe("losers of one upper round enter together", () => {
  it("in the same lower round, whatever the size and the split; nobody plays twice at once or is lost", () => {
    dropTogether = true;
    onTestFinished(() => void (dropTogether = false));
    let seed = 11;
    const random = (a: string, b: string) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return (seed >> 8) % 2 === 0 ? a : b;
    };
    for (let u = 2; u <= 33; u++) {
      for (const l of [0, 2, 3, 5, Math.floor(u / 2), u, u + 3, 2 * u]) {
        if (l === 1 || (l === 0 && u < 3)) continue;
        const at = `${u} above, ${l} below`;
        const { rounds } = tournament(names(u, "u"), l ? names(l, "l") : [], random);
        const lower = rounds.filter((r) => r.koBracketType === "LOSER");
        const rows = lower.flatMap((r) => r.games.map((g) => ({ roundNumber: r.roundNumber, white: g.white.id, black: g.black?.id ?? null })));
        /** The lower round somebody first plays in, or rests in while others of the group play. */
        const firstGame = (id: string) => rows.find((r) => r.black !== null && (r.white === id || r.black === id))?.roundNumber ?? Infinity;
        const losses = new Map<string, number>();
        for (const r of rounds) {
          const ids = r.games.flatMap((g) => [g.white.id, ...(g.black ? [g.black.id] : [])]);
          expect(new Set(ids).size, at).toBe(ids.length);
          for (const g of r.games) if (g.black) { const lost = g.result === "WHITE_WIN" ? g.black.id : g.white.id; losses.set(lost, (losses.get(lost) ?? 0) + 1); }
        }
        const twice = [...losses.values()].filter((n) => n >= 2).length;
        expect(twice, at).toBeGreaterThanOrEqual(u + l - 2 - l);
        for (const w of rounds.filter((r) => r.koBracketType === "WINNER")) {
          const lost = w.games.flatMap((g) => (g.black ? [g.result === "WHITE_WIN" ? g.black.id : g.white.id] : []));
          const entries = lost.map(firstGame).sort((a, b) => a - b);
          // At most one of an odd group rests in the round the others start in.
          expect(entries.filter((n) => n !== entries[0]).length, `${at}, upper round ${w.koRoundIndex! + 1}: ${entries}`).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("three losers and one survivor: all three start in the next lower round", () => {
    const loser = (slot: number, a: string, b: string) => ({ slotNumber: slot, playerAId: a, playerBId: b, playerAScore: 1, playerBScore: 0 });
    const plan = planDoubleElimRounds(
      { bracketType: "WINNER", roundIndex: 1, matchResults: [loser(1, "a", "x"), loser(2, "b", "y"), loser(3, "c", "z")], byeSlots: [] },
      { bracketType: "LOSER", roundIndex: 0, matchResults: [loser(1, "s", "t")], byeSlots: [] },
      { dropTogether: true, loserDropGroups: new Map([["s", 0], ["t", 0]]), loserBracketPlayers: new Set(["s", "t"]) },
    );
    const lower = plan.rounds.find((r) => r.bracketType === "LOSER")!;
    expect(generateKoRoundPairings(lower.slots, 1).matches.map((m) => [m.whitePlayerId, m.blackPlayerId].sort())).toEqual([["s", "z"], ["x", "y"]]);
  });
});
