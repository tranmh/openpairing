import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { digestRow, normalizeReactIds, pinDateFormatting } from "@/test/dom-pin";

/**
 * Byte-level DOM pins for the three pairing views, written BEFORE the
 * component split (docs/plans/maintainability-refactoring.md, Issue 5 / E3).
 * The split must not change a single byte of any cell below.
 *
 * Which view the pairings page mounts (src/app/(dashboard)/tournaments/[id]/
 * pairings/page.tsx, via pairingViewForTournamentType):
 *   SWISS, ROUND_ROBIN, WAM          → PairingsView
 *   SWISS_TEAM, RR_TEAM              → TeamPairingsView
 *   KNOCKOUT                         → KnockoutView (isTeam=false)
 *   KNOCKOUT_TEAM                    → KnockoutView (isTeam=true) with a
 *                                      TeamPairingsView as `teamResultEntry`
 *
 * What static rendering covers: the first render from props — round chips,
 * toolbar / generate / delete / reset controls, empty states, read-only
 * gating, generation suppression, stage CTA, chess960 blocks, the knockout
 * bracket and list built from `initialPairings`.
 *
 * What it cannot cover (effects and events never run under
 * renderToStaticMarkup):
 *   - PairingsView / TeamPairingsView load the selected round's pairings in a
 *     `useEffect` (GET /rounds/:n), so their round body never renders inside
 *     the view here — the populated cells pin the chrome around a loading
 *     round. The individual round table is pinned separately through the
 *     exported `PairingsTable` (result selects, read-only text, colour-swap
 *     buttons, WAM groups, chess960 game chips, score-before cells). The team
 *     round body (match cards, board results, board-order selects) is inline
 *     in TeamPairingsView and has no static coverage.
 *   - Every dialog's open state (sort warning, unrated lottery, FIDE
 *     break-glass, colour swap, delete / reset, exclusions, forbidden pairs,
 *     position override, tied-match resolver) and the manual-pairing editor
 *     (edit mode, drag-and-drop, add-player panel, bye picker, checklist
 *     panel) — all behind user interaction.
 *   - The knockout list view (`view` state starts at "bracket").
 * Those paths are covered by the Playwright UI specs listed in
 * docs/plans/client-refactor-source-text-tests.md.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/tournaments/t1/pairings",
  useSearchParams: () => new URLSearchParams(),
}));

import { PairingsView, PairingsTable } from "../pairings-view";
import { TeamPairingsView } from "../team-pairings-view";
import { KnockoutView } from "../knockout-view";

let restoreDates: () => void;
beforeAll(() => {
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00Z"), toFake: ["Date"] });
  restoreDates = pinDateFormatting();
});
afterAll(() => {
  restoreDates();
  vi.useRealTimers();
});

function render(element: React.ReactElement): string {
  return normalizeReactIds(renderToStaticMarkup(element));
}

// ─── Fixtures ───────────────────────────────────────────────────────────────

const ROUND_STATES = {
  none: [],
  paired: [
    { id: "r1", roundNumber: 1, status: "COMPLETED", createdAt: "2026-06-01T09:05:00Z" },
    { id: "r2", roundNumber: 2, status: "PAIRED", createdAt: "2026-06-02T09:10:00Z" },
  ],
  inProgress: [
    { id: "r1", roundNumber: 1, status: "COMPLETED", createdAt: "2026-06-01T09:05:00Z" },
    { id: "r2", roundNumber: 2, status: "IN_PROGRESS", createdAt: "2026-06-02T09:10:00Z" },
  ],
  completed: [
    { id: "r1", roundNumber: 1, status: "COMPLETED", createdAt: "2026-06-01T09:05:00Z" },
    { id: "r2", roundNumber: 2, status: "COMPLETED", createdAt: "2026-06-02T09:10:00Z" },
  ],
  // Round-robin auto modes generate the whole schedule at once: the later
  // rounds exist as PENDING placeholders.
  withPending: [
    { id: "r1", roundNumber: 1, status: "COMPLETED", createdAt: "2026-06-01T09:05:00Z" },
    { id: "r2", roundNumber: 2, status: "PAIRED", createdAt: "2026-06-01T09:05:00Z" },
    { id: "r3", roundNumber: 3, status: "PENDING", createdAt: "2026-06-01T09:05:00Z" },
  ],
  finished: [
    { id: "r1", roundNumber: 1, status: "COMPLETED", createdAt: "2026-06-01T09:05:00Z" },
    { id: "r2", roundNumber: 2, status: "COMPLETED", createdAt: "2026-06-02T09:10:00Z" },
    { id: "r3", roundNumber: 3, status: "COMPLETED", createdAt: "2026-06-03T09:15:00Z" },
  ],
} as const;
type RoundState = keyof typeof ROUND_STATES;
const ALL_ROUND_STATES = Object.keys(ROUND_STATES) as RoundState[];

const PLAYERS = [
  { id: "p1", name: "Alpha, Anna", startingRank: 1 },
  { id: "p2", name: "Beta, Bert", startingRank: 2 },
  { id: "p3", name: "Gamma, Gina", startingRank: 3 },
  { id: "p4", name: "Delta, Dirk", startingRank: 4 },
];

const SCHEDULE = {
  1: "2026-06-01T09:00:00Z",
  2: "2026-06-02T09:00:00Z",
  3: "2026-06-03T09:00:00Z",
};

const STAGE_CTA = <button type="button" data-testid="stage-cta">CLOSE-STAGE-CTA</button>;

/** Optional-prop variants applied on top of every (type × readOnly × rounds) cell. */
const VARIANTS = {
  plain: {},
  decorated: {
    canReopenRound: true,
    canChangeSortCriterion: true,
    scheduleMap: SCHEDULE,
    roundLabels: { 1: "Runde 1 (Vorrunde)", 2: "Runde 2 (Vorrunde)", 3: "Viertelfinale" },
    stageRoundBudget: 3,
  },
  suppressed: { generationSuppressed: true },
  stageAction: { stageAction: STAGE_CTA },
  chess960Tournament: { chess960: { mode: "TOURNAMENT", tournamentSp: 518 } },
  chess960Round: { chess960: { mode: "ROUND", tournamentSp: null } },
  chess960Game: { chess960: { mode: "GAME", tournamentSp: null } },
} as const;
type Variant = keyof typeof VARIANTS;
const ALL_VARIANTS = Object.keys(VARIANTS) as Variant[];

// ─── PairingsView (SWISS / ROUND_ROBIN × rrMode / WAM) ────────────────────────

const INDIVIDUAL_CONFIGS = [
  { label: "SWISS", tournamentType: "SWISS", rrMode: "standard" },
  { label: "ROUND_ROBIN/standard", tournamentType: "ROUND_ROBIN", rrMode: "standard" },
  { label: "ROUND_ROBIN/scheveningen", tournamentType: "ROUND_ROBIN", rrMode: "scheveningen" },
  { label: "ROUND_ROBIN/simultaneous", tournamentType: "ROUND_ROBIN", rrMode: "simultaneous" },
  { label: "ROUND_ROBIN/manual", tournamentType: "ROUND_ROBIN", rrMode: "manual" },
  { label: "WAM", tournamentType: "WAM", rrMode: "standard" },
] as const;

function individual(
  config: (typeof INDIVIDUAL_CONFIGS)[number],
  readOnly: boolean,
  rounds: RoundState,
  variant: Variant,
): string {
  return render(
    <PairingsView
      tournamentId="t1"
      tournamentType={config.tournamentType}
      totalRounds={3}
      initialRounds={ROUND_STATES[rounds] as never}
      sortingDisplay="NATIONAL_RATING"
      rrMode={config.rrMode}
      rrHostPlayerId={config.rrMode === "simultaneous" ? "p1" : undefined}
      players={PLAYERS}
      playerGroups={config.tournamentType === "WAM" ? { p1: "A", p2: "A", p3: "B", p4: "B" } : undefined}
      readOnly={readOnly}
      {...(VARIANTS[variant] as Record<string, unknown>)}
    />,
  );
}

// ─── TeamPairingsView (SWISS_TEAM / RR_TEAM) ────────────────────────────────

const TEAM_TYPES = ["SWISS_TEAM", "RR_TEAM"] as const;

function team(
  tournamentType: string,
  readOnly: boolean,
  rounds: RoundState,
  variant: Variant,
): string {
  const { canReopenRound: _ignored, ...variantProps } = VARIANTS[variant] as Record<string, unknown>;
  void _ignored; // TeamPairingsView has no canReopenRound prop
  return render(
    <TeamPairingsView
      tournamentId="t1"
      tournamentType={tournamentType}
      totalRounds={3}
      initialRounds={ROUND_STATES[rounds] as never}
      sortingDisplay="NATIONAL_RATING"
      readOnly={readOnly}
      {...variantProps}
    />,
  );
}

// ─── KnockoutView (KNOCKOUT / KNOCKOUT_TEAM) ────────────────────────────────

const ko = (id: string, name: string, startingRank: number) => ({ id, name, startingRank });
const A = ko("p1", "Alpha, Anna", 1);
const B = ko("p2", "Beta, Bert", 2);
const C = ko("p3", "Gamma, Gina", 3);
const D = ko("p4", "Delta, Dirk", 4);
const E = ko("p5", "Epsilon, Eva", 5);

type KoPairing = {
  id: string;
  boardNumber: number;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  chess960Sp?: number | null;
  whitePlayer: ReturnType<typeof ko> | null;
  blackPlayer: ReturnType<typeof ko> | null;
  broadcastGame?: { id: string; status: string } | null;
};
const game = (
  id: string,
  board: number,
  slot: number,
  match: number,
  white: ReturnType<typeof ko>,
  black: ReturnType<typeof ko> | null,
  result: string,
  extra: Partial<KoPairing> = {},
): KoPairing => ({
  id,
  boardNumber: board,
  result,
  koBracketSlot: slot,
  koMatchNumber: match,
  whitePlayer: white,
  blackPlayer: black,
  ...extra,
});

/** Bracket scenarios: rounds + pairings + the props the page derives for them. */
const KO_SCENARIOS = {
  // Pre-R1: no rounds yet, the label fallback comes from the entrant count.
  empty: { rounds: [], pairings: [], persisted: null, entrants: 5, gamesPerMatch: 1 },
  // Single elimination, R1 paired (one bye, one live game), nothing played.
  r1Paired: {
    rounds: [{ id: "k1", roundNumber: 1, status: "PAIRED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null }],
    pairings: [
      {
        roundId: "k1",
        pairings: [
          game("g1", 1, 1, 1, A, null, "BYE"),
          game("g2", 2, 2, 1, B, C, "NOT_PLAYED", { broadcastGame: { id: "bg1", status: "LIVE" } }),
          game("g3", 3, 3, 1, D, E, "NOT_PLAYED"),
        ],
      },
    ],
    persisted: 3,
    entrants: 5,
    gamesPerMatch: 1,
  },
  // Two-game matches: R1 completed (one decided, one tied → tiebreak round),
  // R2 paired with a RAPID tiebreak sub-round.
  multiGameTiebreak: {
    rounds: [
      { id: "k1", roundNumber: 1, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k2", roundNumber: 2, status: "PAIRED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: "RAPID", chess960Sp: null },
    ],
    pairings: [
      {
        roundId: "k1",
        pairings: [
          game("g1", 1, 1, 1, A, B, "WHITE_WIN"),
          game("g2", 2, 1, 2, B, A, "DRAW"),
          game("g3", 3, 2, 1, C, D, "DRAW"),
          game("g4", 4, 2, 2, D, C, "DRAW"),
        ],
      },
      { roundId: "k2", pairings: [game("g5", 1, 2, 1, C, D, "NOT_PLAYED")] },
    ],
    persisted: 1,
    entrants: 4,
    gamesPerMatch: 2,
  },
  // Single elimination finished: semis + final completed (champion shown).
  finished: {
    rounds: [
      { id: "k1", roundNumber: 1, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k2", roundNumber: 2, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null, chess960Sp: null },
    ],
    pairings: [
      { roundId: "k1", pairings: [game("g1", 1, 1, 1, A, D, "WHITE_WIN"), game("g2", 2, 2, 1, B, C, "BLACK_WIN_FORFEIT")] },
      { roundId: "k2", pairings: [game("g3", 1, 1, 1, A, C, "DRAW"), game("g4", 2, 1, 2, C, A, "BLACK_WIN")] },
    ],
    persisted: 2,
    entrants: 4,
    gamesPerMatch: 2,
  },
  // Double elimination (grand final: single final): winner + loser + GF rounds.
  doubleSingleFinal: {
    rounds: [
      { id: "k1", roundNumber: 1, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k2", roundNumber: 2, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null, chess960Sp: null },
      { id: "k3", roundNumber: 3, status: "COMPLETED", koBracketType: "LOSER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k4", roundNumber: 4, status: "PAIRED", koBracketType: "GRAND_FINAL", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
    ],
    pairings: [
      { roundId: "k1", pairings: [game("g1", 1, 1, 1, A, D, "WHITE_WIN"), game("g2", 2, 2, 1, B, C, "WHITE_WIN")] },
      { roundId: "k2", pairings: [game("g3", 1, 1, 1, A, B, "WHITE_WIN")] },
      { roundId: "k3", pairings: [game("g4", 1, 1, 1, D, C, "BLACK_WIN")] },
      { roundId: "k4", pairings: [game("g5", 1, 1, 1, A, C, "NOT_PLAYED")] },
    ],
    persisted: 2,
    entrants: 4,
    gamesPerMatch: 1,
  },
  // Double elimination with bracket reset: the reset match is played.
  doubleBracketReset: {
    rounds: [
      { id: "k1", roundNumber: 1, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k2", roundNumber: 2, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null, chess960Sp: null },
      { id: "k3", roundNumber: 3, status: "COMPLETED", koBracketType: "LOSER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k4", roundNumber: 4, status: "COMPLETED", koBracketType: "GRAND_FINAL", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
      { id: "k5", roundNumber: 5, status: "PAIRED", koBracketType: "GRAND_FINAL_RESET", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: null },
    ],
    pairings: [
      { roundId: "k1", pairings: [game("g1", 1, 1, 1, A, D, "WHITE_WIN"), game("g2", 2, 2, 1, B, C, "WHITE_WIN")] },
      { roundId: "k2", pairings: [game("g3", 1, 1, 1, A, B, "WHITE_WIN")] },
      { roundId: "k3", pairings: [game("g4", 1, 1, 1, D, C, "BLACK_WIN")] },
      { roundId: "k4", pairings: [game("g5", 1, 1, 1, A, C, "BLACK_WIN")] },
      { roundId: "k5", pairings: [game("g6", 1, 1, 1, C, A, "NOT_PLAYED")] },
    ],
    persisted: 2,
    entrants: 4,
    gamesPerMatch: 1,
  },
  // Chess960 positions on rounds and games (GAME mode shows per-game chips).
  chess960: {
    rounds: [{ id: "k1", roundNumber: 1, status: "PAIRED", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: null, chess960Sp: 312 }],
    pairings: [
      {
        roundId: "k1",
        pairings: [
          game("g1", 1, 1, 1, A, D, "NOT_PLAYED", { chess960Sp: 17 }),
          game("g2", 2, 2, 1, B, C, "NOT_PLAYED", { chess960Sp: 940 }),
        ],
      },
    ],
    persisted: 2,
    entrants: 4,
    gamesPerMatch: 1,
  },
} as const;
type KoScenario = keyof typeof KO_SCENARIOS;
const ALL_KO_SCENARIOS = Object.keys(KO_SCENARIOS) as KoScenario[];

const KO_VARIANTS = {
  plain: {},
  sortCriterion: { canChangeSortCriterion: true },
  suppressed: { generationSuppressed: true },
  stageAction: { stageAction: STAGE_CTA },
  chess960Game: { chess960: { mode: "GAME", tournamentSp: null } },
  chess960Tournament: { chess960: { mode: "TOURNAMENT", tournamentSp: 518 } },
} as const;
type KoVariant = keyof typeof KO_VARIANTS;
const ALL_KO_VARIANTS = Object.keys(KO_VARIANTS) as KoVariant[];

function knockout(isTeam: boolean, readOnly: boolean, scenario: KoScenario, variant: KoVariant): string {
  const s = KO_SCENARIOS[scenario];
  const variantProps = KO_VARIANTS[variant] as Record<string, unknown>;
  return render(
    <KnockoutView
      tournamentId="t1"
      initialRounds={s.rounds as never}
      initialPairings={s.pairings as never}
      isTeam={isTeam}
      persistedKoTotalRounds={s.persisted}
      activeEntrantCount={s.entrants}
      koRules={{ koGamesPerMatch: s.gamesPerMatch }}
      readOnly={readOnly}
      // The page passes chess960 to the individual bracket only.
      {...(isTeam ? { ...variantProps, chess960: undefined } : variantProps)}
      teamResultEntry={
        isTeam ? (
          <TeamPairingsView
            tournamentId="t1"
            tournamentType="KNOCKOUT_TEAM"
            totalRounds={3}
            initialRounds={s.rounds as never}
            sortingDisplay="NATIONAL_RATING"
            readOnly={readOnly}
            {...(variantProps.chess960 ? { chess960: variantProps.chess960 as never } : {})}
            {...(variantProps.generationSuppressed ? { generationSuppressed: true } : {})}
            {...(variantProps.canChangeSortCriterion ? { canChangeSortCriterion: true } : {})}
          />
        ) : undefined
      }
    />,
  );
}

// ─── PairingsTable (the individual round body, exported) ────────────────────

const rated = (id: string, name: string, nat: number, int: number, startingRank: number) => ({
  id,
  name,
  ratingNational: nat,
  ratingInternational: int,
  startingRank,
});
const TABLE_PAIRINGS = [
  {
    id: "x1",
    boardNumber: 1,
    result: "WHITE_WIN",
    whitePlayer: rated("p1", "Alpha, Anna", 2100, 2150, 1),
    blackPlayer: rated("p4", "Delta, Dirk", 1850, 0, 4),
    chess960Sp: 518,
    broadcastGame: { id: "bg1", status: "LIVE" },
  },
  {
    id: "x2",
    boardNumber: 2,
    result: "NOT_PLAYED",
    whitePlayer: rated("p3", "Gamma, Gina", 1900, 1950, 3),
    blackPlayer: rated("p2", "Beta, Bert", 2000, 0, 2),
    chess960Sp: null,
  },
  {
    id: "x3",
    boardNumber: 3,
    result: "DRAW",
    whitePlayer: rated("p6", "Zeta, Zoe", 0, 1700, 6),
    blackPlayer: rated("p7", "Eta, Emil", 0, 0, 7),
  },
  {
    id: "x4",
    boardNumber: 4,
    result: "BYE",
    whitePlayer: rated("p5", "Epsilon, Eva", 1600, 0, 5),
    blackPlayer: null,
  },
];
const TABLE_LABELS = {
  bd: "BD",
  white: "WHITE",
  result: "RESULT",
  black: "BLACK",
  bye: "BYE-LABEL",
  group: "GROUP",
  swapColors: "SWAP",
  scoreBefore: "POINTS-BEFORE",
};
const TABLE_STATUSES = ["PAIRED", "IN_PROGRESS", "COMPLETED"] as const;
const TABLE_SORTINGS = ["NATIONAL_RATING", "INTERNATIONAL_RATING", "INT_THEN_NAT_RATING", "RATING_MAX"] as const;

function table(opts: {
  status: string;
  readOnly: boolean;
  swap: boolean;
  groups: boolean;
  chess960Game: boolean;
  scores: boolean;
  sorting?: string;
}): string {
  return render(
    <PairingsTable
      pairings={TABLE_PAIRINGS as never}
      status={opts.status}
      sortingDisplay={opts.sorting ?? "NATIONAL_RATING"}
      playerGroups={opts.groups ? { p1: "A", p3: "A", p6: "B", p5: "B" } : undefined}
      onResultChange={() => {}}
      onSwapColors={opts.swap ? () => {} : undefined}
      labels={TABLE_LABELS}
      chess960Game={opts.chess960Game ? { tournamentId: "t1", roundNumber: 2, onUpdated: () => {} } : null}
      readOnly={opts.readOnly}
      scoresBefore={opts.scores ? { p1: 1.5, p2: 1, p3: 0.5, p4: 0, p5: 2 } : undefined}
    />,
  );
}

// ─── Sanity: the fixtures reach the branches they are meant to ──────────────

describe("fixture sanity", () => {
  it("PairingsView offers generation on an empty Swiss and hides it read-only", () => {
    expect(individual(INDIVIDUAL_CONFIGS[0], false, "none", "plain")).toContain("pairing.");
    const editable = individual(INDIVIDUAL_CONFIGS[0], false, "paired", "plain");
    const readOnly = individual(INDIVIDUAL_CONFIGS[0], true, "paired", "plain");
    expect(editable).toContain("pairing.nextRound");
    expect(readOnly).not.toContain("pairing.nextRound");
  });

  it("KnockoutView renders the bracket players from initialPairings", () => {
    const html = knockout(false, false, "r1Paired", "plain");
    expect(html).toContain("Beta, Bert");
    expect(html).toContain("Epsilon, Eva");
  });

  it("KnockoutView team mode mounts the team result entry", () => {
    const withEntry = knockout(true, false, "r1Paired", "plain");
    const withoutEntry = render(
      <KnockoutView tournamentId="t1" initialRounds={[]} initialPairings={[]} isTeam />,
    );
    expect(withEntry).not.toBe(withoutEntry);
  });

  it("is deterministic across renders", () => {
    const a = individual(INDIVIDUAL_CONFIGS[1], false, "withPending", "decorated");
    const b = individual(INDIVIDUAL_CONFIGS[1], false, "withPending", "decorated");
    expect(a).toBe(b);
  });
});

// ─── Full snapshots (readable diffs for representative cells) ───────────────

describe("representative full snapshots", () => {
  it("PairingsView SWISS, editable, paired round, decorated", () => {
    expect(individual(INDIVIDUAL_CONFIGS[0], false, "paired", "decorated")).toMatchSnapshot();
  });

  it("PairingsView ROUND_ROBIN/standard, editable, no rounds", () => {
    expect(individual(INDIVIDUAL_CONFIGS[1], false, "none", "plain")).toMatchSnapshot();
  });

  it("PairingsView WAM, read-only, completed rounds", () => {
    expect(individual(INDIVIDUAL_CONFIGS[5], true, "completed", "plain")).toMatchSnapshot();
  });

  it("TeamPairingsView SWISS_TEAM, editable, paired round, chess960 ROUND", () => {
    expect(team("SWISS_TEAM", false, "paired", "chess960Round")).toMatchSnapshot();
  });

  it("KnockoutView KNOCKOUT, editable, two-game matches with tiebreak round", () => {
    expect(knockout(false, false, "multiGameTiebreak", "plain")).toMatchSnapshot();
  });

  it("KnockoutView KNOCKOUT, double elimination with bracket reset, read-only", () => {
    expect(knockout(false, true, "doubleBracketReset", "plain")).toMatchSnapshot();
  });

  it("PairingsTable PAIRED, editable, swap + chess960 game + scores", () => {
    expect(
      table({ status: "PAIRED", readOnly: false, swap: true, groups: false, chess960Game: true, scores: true }),
    ).toMatchSnapshot();
  });

  it("PairingsTable COMPLETED, read-only, WAM groups", () => {
    expect(
      table({ status: "COMPLETED", readOnly: true, swap: false, groups: true, chess960Game: false, scores: false }),
    ).toMatchSnapshot();
  });

  it("KnockoutView KNOCKOUT_TEAM, editable, R1 paired", () => {
    expect(knockout(true, false, "r1Paired", "plain")).toMatchSnapshot();
  });
});

// ─── Digest matrices (every cell, byte-level) ───────────────────────────────

describe("digest matrices", () => {
  it(`PairingsView: ${INDIVIDUAL_CONFIGS.length} configs × readOnly × ${ALL_ROUND_STATES.length} round states × ${ALL_VARIANTS.length} variants`, () => {
    const rows: string[] = [];
    for (const config of INDIVIDUAL_CONFIGS) {
      for (const readOnly of [false, true]) {
        for (const rounds of ALL_ROUND_STATES) {
          for (const variant of ALL_VARIANTS) {
            rows.push(
              digestRow(
                `${config.label}/${readOnly ? "ro" : "rw"}/${rounds}/${variant}`,
                individual(config, readOnly, rounds, variant),
              ),
            );
          }
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`PairingsTable: ${TABLE_STATUSES.length} statuses × readOnly × swap × groups × chess960 game × scores, plus ${TABLE_SORTINGS.length} rating displays`, () => {
    const rows: string[] = [];
    const bools = [false, true];
    for (const status of TABLE_STATUSES) {
      for (const readOnly of bools) {
        for (const swap of bools) {
          for (const groups of bools) {
            for (const chess960Game of bools) {
              for (const scores of bools) {
                const label = [status, readOnly ? "ro" : "rw", swap && "swap", groups && "groups", chess960Game && "c960", scores && "scores"]
                  .filter(Boolean)
                  .join("/");
                rows.push(digestRow(label, table({ status, readOnly, swap, groups, chess960Game, scores })));
              }
            }
          }
        }
      }
    }
    for (const sorting of TABLE_SORTINGS) {
      rows.push(
        digestRow(
          `sorting/${sorting}`,
          table({ status: "PAIRED", readOnly: false, swap: false, groups: false, chess960Game: false, scores: false, sorting }),
        ),
      );
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`TeamPairingsView: ${TEAM_TYPES.length} types × readOnly × ${ALL_ROUND_STATES.length} round states × ${ALL_VARIANTS.length} variants`, () => {
    const rows: string[] = [];
    for (const type of TEAM_TYPES) {
      for (const readOnly of [false, true]) {
        for (const rounds of ALL_ROUND_STATES) {
          for (const variant of ALL_VARIANTS) {
            rows.push(
              digestRow(`${type}/${readOnly ? "ro" : "rw"}/${rounds}/${variant}`, team(type, readOnly, rounds, variant)),
            );
          }
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it(`KnockoutView: KNOCKOUT + KNOCKOUT_TEAM × readOnly × ${ALL_KO_SCENARIOS.length} scenarios × ${ALL_KO_VARIANTS.length} variants`, () => {
    const rows: string[] = [];
    for (const isTeam of [false, true]) {
      for (const readOnly of [false, true]) {
        for (const scenario of ALL_KO_SCENARIOS) {
          for (const variant of ALL_KO_VARIANTS) {
            rows.push(
              digestRow(
                `${isTeam ? "KNOCKOUT_TEAM" : "KNOCKOUT"}/${readOnly ? "ro" : "rw"}/${scenario}/${variant}`,
                knockout(isTeam, readOnly, scenario, variant),
              ),
            );
          }
        }
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });
});
