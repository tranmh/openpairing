import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";

/**
 * Byte-level pin of a LOADED team round (docs/plans/entropy-refactoring-round-2.md,
 * Issue 4 review). `pairing-views-dom-pin.test.tsx` renders the views
 * statically, so TeamPairingsView's round body (match cards, boards, results
 * as text, per-board Chess960 chips) never renders there. Here the view is
 * mounted with the component harness, its round GET answers, and the markup
 * of the loaded round is pinned with the same helpers (`normalizeReactIds`,
 * `digestRow`, `pinDateFormatting`). A changed digest is a behaviour change:
 * never rebaseline it in a refactor.
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { TeamPairingsView } from "../../team-pairings-view";
import { digestRow, normalizeReactIds, pinDateFormatting } from "@/test/dom-pin";
import { T, fakeApi, json, mountView, player } from "./fixtures";
import { resetSpies } from "./spies";
import { summary, teamRound } from "./team-data";

let restoreDates: () => void;
beforeAll(() => {
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00Z"), toFake: ["Date"] });
  restoreDates = pinDateFormatting();
});
afterAll(() => {
  restoreDates();
  vi.useRealTimers();
});

beforeEach(() => resetSpies());
afterEach(() => vi.unstubAllGlobals());

const CARL = player("c1", "Carl", 1700, 5);
const CORA = player("c2", "Cora", 1600, 6);
const CHARLIE = {
  id: "tC",
  name: "Charlie",
  shortName: "CHA",
  members: [
    { boardNumber: 1, player: CARL },
    { boardNumber: 2, player: CORA },
  ],
};

/**
 * Round 3, completed, Chess960 per game: Alpha – Bravo with a played board
 * (1 - 0) and a forfeit board (the black home player wins by forfeit), a
 * board Alpha could not staff, and Charlie's bye.
 */
function loadedRound() {
  const r = teamRound(3, { status: "COMPLETED", board1: "WHITE_WIN", board2: "WHITE_WIN_FORFEIT", boardSp: 17 });
  const [match] = r.teamPairings;
  return {
    ...r,
    teamPairings: [
      {
        ...match,
        homeScore: 1,
        awayScore: 2,
        boardPairings: [
          ...match.boardPairings,
          {
            id: "bp3-3",
            boardNumber: 3,
            // Alpha is one player short: Bravo's player wins by forfeit.
            result: "WHITE_WIN_FORFEIT",
            whitePlayer: player("b3", "Bodo", 1750, 7),
            blackPlayer: null,
            whiteIsHome: false,
            chess960Sp: 940,
          },
        ],
      },
      {
        id: "tp3-bye",
        homeScore: 2,
        awayScore: 0,
        homeTeam: CHARLIE,
        awayTeam: null,
        boardPairings: [
          { id: "bp3-b1", boardNumber: 1, result: "BYE", whitePlayer: CARL, blackPlayer: null, whiteIsHome: true, chess960Sp: null },
          { id: "bp3-b2", boardNumber: 2, result: "BYE", whitePlayer: CORA, blackPlayer: null, whiteIsHome: true, chess960Sp: null },
        ],
      },
    ],
    teamScoresBefore: { tA: 2, tB: 3, tC: 1 },
  };
}

describe("TeamPairingsView, a loaded round", () => {
  it("SWISS_TEAM, editable, completed round 3: Chess960 GAME chips, a forfeit board, an unstaffed board, a bye match, results as text", async () => {
    const api = fakeApi();
    api.on("GET", `${T}/rounds/3`, json(200, loadedRound()));
    const v = mountView(TeamPairingsView, {
      tournamentId: "t1",
      tournamentType: "SWISS_TEAM",
      totalRounds: 5,
      initialRounds: [summary(1, "COMPLETED"), summary(2, "COMPLETED"), summary(3, "COMPLETED")],
      sortingDisplay: "NATIONAL_RATING",
      chess960: { mode: "GAME", tournamentSp: null },
      canReopenRound: true,
    });
    await v.settle();
    const html = normalizeReactIds(v.html);

    // The fixture reaches the branches it is meant to.
    expect(html).not.toContain("common.loading");
    expect(html).toContain(" — BYE");
    expect(html).toContain("<span>1 - 0</span>");
    expect(html.match(/data-testid="score-before"/g)?.length).toBe(3);
    expect(html).toContain("Bodo");
    // Boards 1 and 2 (the unstaffed board and the bye carry no position chip).
    expect(html.match(/chess960\.spShort/g)?.length).toBe(2);

    expect(digestRow("SWISS_TEAM/rw/loaded-completed/chess960Game", html)).toMatchSnapshot();
  });
});
