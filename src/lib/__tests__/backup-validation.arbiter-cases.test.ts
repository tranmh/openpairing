/**
 * Arbiter cases for the validation of an uploaded / stored backup file
 * (`backupSchema`, src/lib/validations/backup.ts) and the tournament row a
 * restore writes from it (`buildTournamentData`).
 *
 * The rule: a file the restore cannot write must be refused up front (400,
 * "invalid backup format", nothing touched) instead of failing half way in
 * the database (500); an older backup that lacks newer sections or columns
 * must still restore, with the column defaults.
 */
import { describe, expect, it } from "vitest";
import { CategoryType, GameResult, TiebreakType } from "@/generated/prisma/enums";
import { buildTournamentData } from "../backup";
import { backupSchema } from "../validations/backup";
import { STAGE_SYSTEMS, TOURNAMENT_TYPES } from "../tournament-types";

type Rec = Record<string, unknown>;

function minimal(over: Rec = {}, tournament: Rec = {}): Rec {
  return {
    version: "1.1",
    exportedAt: "2026-03-01T12:00:00.000Z",
    tournament: {
      name: "Vereinsmeisterschaft",
      type: "SWISS",
      status: "IN_PROGRESS",
      timeControlType: "STANDARD",
      rounds: 7,
      ratedFide: false,
      ratedNational: true,
      pointsForBye: 1,
      ...tournament,
    },
    players: [
      { startingRank: 1, name: "Anna" },
      { startingRank: 2, name: "Bernd" },
    ],
    ...over,
  };
}

const withRound = (pairing: Rec, round: Rec = {}) =>
  minimal({ rounds: [{ roundNumber: 1, status: "COMPLETED", pairings: [pairing], ...round }] });

const game = (over: Rec = {}) => ({ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "DRAW", ...over });

const ok = (data: unknown) => backupSchema.safeParse(data).success;

// ─── Not a backup at all ─────────────────────────────────────────────────────

describe("a file that is not a backup is refused", () => {
  it.each([
    ["null", null],
    ["an array", [minimal()]],
    ["a string (the raw file text)", JSON.stringify(minimal())],
    ["an empty object", {}],
    ["a TRF-like object", { header: "012 Open", players: "001 ..." }],
    ["a tournament without players (truncated file)", { version: "1.1", exportedAt: "x", tournament: minimal().tournament }],
    ["players without the tournament", { version: "1.1", exportedAt: "x", players: [] }],
  ])("%s", (_label, data) => {
    expect(ok(data)).toBe(false);
  });
});

// ─── Versions ────────────────────────────────────────────────────────────────

describe("format versions", () => {
  it.each(["1.0", "1.1", "2.0"])("version %s is accepted (the content decides, not the label)", (version) => {
    expect(ok({ ...minimal(), version })).toBe(true);
  });

  it("a numeric version is refused (the format always writes a string)", () => {
    expect(ok({ ...minimal(), version: 1.1 })).toBe(false);
  });

  it("a backup of version 1.0 with only the original sections restores (no stages, no registrations)", () => {
    const parsed = backupSchema.safeParse(withRound(game()));
    expect(parsed.success).toBe(true);
    expect(parsed.data?.stages).toBeUndefined();
    expect(parsed.data?.registrations).toBeUndefined();
  });

  it("unknown extra keys of a newer version are kept (passthrough), not refused", () => {
    const parsed = backupSchema.safeParse(minimal({}, { someFutureSetting: 42 }));
    expect(parsed.success).toBe(true);
    expect((parsed.data!.tournament as Rec).someFutureSetting).toBe(42);
  });
});

// ─── Tournament section ──────────────────────────────────────────────────────

describe("tournament section", () => {
  it.each(TOURNAMENT_TYPES.map((t) => [t]))("type %s is accepted", (type) => {
    expect(ok(minimal({}, { type }))).toBe(true);
  });

  it.each([["MULTI_STAGE"], ["PLACEMENT_BRACKET"], ["swiss"], [""]])("type %s is refused (not a tournament type)", (type) => {
    expect(ok(minimal({}, { type }))).toBe(false);
  });

  it.each([["SETUP"], ["IN_PROGRESS"], ["COMPLETED"]])("status %s is accepted", (status) => {
    expect(ok(minimal({}, { status }))).toBe(true);
  });

  it.each([["ARCHIVED"], ["DRAFT"]])("status %s is refused", (status) => {
    expect(ok(minimal({}, { status }))).toBe(false);
  });

  it.each([["RAPID"], ["BLITZ"]])("time control %s is accepted", (timeControlType) => {
    expect(ok(minimal({}, { timeControlType }))).toBe(true);
  });

  it("an unknown time-control type is refused", () => {
    expect(ok(minimal({}, { timeControlType: "BULLET" }))).toBe(false);
  });

  it.each([
    ["ratedFide as a string", { ratedFide: "false" }],
    ["pointsForBye as a string", { pointsForBye: "1" }],
    ["rounds as 7.5", { rounds: 7.5 }],
    ["a KO bracket format the app does not know", { koBracketFormat: "TRIPLE_ELIMINATION" }],
    ["a grand-final mode the app does not know", { koGrandFinalMode: "BEST_OF_THREE" }],
    ["a Chess960 mode the app does not know", { chess960Mode: "MATCH" }],
    ["koGamesPerMatch 1.5", { koGamesPerMatch: 1.5 }],
    ["rrHostPlayerRank 1.5", { rrHostPlayerRank: 1.5 }],
    ["an id that is a number", { id: 12 }],
  ])("%s is refused", (_label, tournament) => {
    expect(ok(minimal({}, tournament))).toBe(false);
  });

  it.each([
    ["all knockout settings null (a Swiss backup)", { koBracketFormat: null, koGrandFinalMode: null, koSeedingMethod: null, koTiebreakPolicy: null }],
    ["double elimination with bracket reset", { koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode: "BRACKET_RESET" }],
    ["FIDE full tiebreak policy", { koTiebreakPolicy: "FIDE_FULL" }],
    ["half point for a bye", { pointsForBye: 0.5 }],
    ["zero points for a bye", { pointsForBye: 0 }],
    ["Chess960 per game with a start position", { chess960: true, chess960Mode: "GAME", chess960Sp: 518 }],
  ])("%s is accepted", (_label, tournament) => {
    expect(ok(minimal({}, tournament))).toBe(true);
  });
});

// ─── Players ─────────────────────────────────────────────────────────────────

describe("players", () => {
  it("a tournament with no players (set up, nobody entered yet) restores", () => {
    expect(ok(minimal({ players: [] }))).toBe(true);
  });

  it.each([
    ["umlauts", "Jürgen Weiß-Öztürk"],
    ["Arabic (RTL)", "محمد العلي"],
    ["an empty name", ""],
    ["a 500-character name", "N".repeat(500)],
  ])("a player name with %s is accepted as it is", (_label, name) => {
    const parsed = backupSchema.safeParse(minimal({ players: [{ startingRank: 1, name }] }));
    expect(parsed.success).toBe(true);
    expect(parsed.data!.players[0].name).toBe(name);
  });

  it.each([
    ["name as a number", { startingRank: 1, name: 42 }],
    ["startingRank as a string", { startingRank: "1", name: "A" }],
    ["active as 'yes'", { startingRank: 1, name: "A", active: "yes" }],
    ["unknown profile consent", { startingRank: 1, name: "A", profileConsent: "MAYBE" }],
    ["unknown entry fee status", { startingRank: 1, name: "A", entryFeeStatus: "REFUNDED" }],
    ["withdrawal time as a number", { startingRank: 1, name: "A", withdrawnAt: 1700000000 }],
    ["userId as a number", { startingRank: 1, name: "A", userId: 7 }],
  ])("%s is refused", (_label, p) => {
    expect(ok(minimal({ players: [p] }))).toBe(false);
  });

  it.each([
    ["a withdrawn player with time and reason", { startingRank: 1, name: "A", active: false, withdrawnAt: "2026-03-01T15:00:00.000Z", withdrawnReason: "krank" }],
    ["a withdrawal time as a Date (in-process backup)", { startingRank: 1, name: "A", withdrawnAt: new Date("2026-03-01T15:00:00Z") }],
    ["fee waived and opted in", { startingRank: 1, name: "A", entryFeeStatus: "WAIVED", profileConsent: "OPT_IN" }],
    ["starting rank 0 (a row never sorted)", { startingRank: 0, name: "A" }],
  ])("%s is accepted", (_label, p) => {
    expect(ok(minimal({ players: [p] }))).toBe(true);
  });
});

// ─── Rounds and games ────────────────────────────────────────────────────────

describe("rounds and games", () => {
  it.each(Object.values(GameResult).map((r) => [r]))("result %s is accepted", (result) => {
    expect(ok(withRound(game({ result })))).toBe(true);
  });

  it.each([["1-0"], ["½-½"], ["+/-"], ["white_win"], [""]])("result %s (not a result code) is refused before anything is written", (result) => {
    expect(ok(withRound(game({ result })))).toBe(false);
  });

  it("a bye (no black player) is accepted with a null black rank", () => {
    expect(ok(withRound(game({ blackPlayerRank: null, result: "BYE" })))).toBe(true);
  });

  it("a game without a black key at all is refused (a truncated pairing, not a bye)", () => {
    const { blackPlayerRank: _b, ...rest } = game();
    expect(ok(withRound(rest))).toBe(false);
  });

  it("a game without its white player is refused", () => {
    const { whitePlayerRank: _w, ...rest } = game();
    expect(ok(withRound(rest))).toBe(false);
  });

  it("a round without its pairings array is refused", () => {
    expect(ok(minimal({ rounds: [{ roundNumber: 1, status: "PENDING" }] }))).toBe(false);
  });

  it("a round with an empty pairings array (a PENDING placeholder) is accepted", () => {
    expect(ok(minimal({ rounds: [{ roundNumber: 1, status: "PENDING", pairings: [] }] }))).toBe(true);
  });

  it.each([["PENDING"], ["PAIRED"], ["IN_PROGRESS"], ["COMPLETED"]])("round status %s is accepted", (status) => {
    expect(ok(withRound(game(), { status }))).toBe(true);
  });

  it.each(STAGE_SYSTEMS.map((s) => [s]))("a round paired by %s is accepted", (pairingSystem) => {
    expect(ok(withRound(game(), { pairingSystem }))).toBe(true);
  });

  it.each([
    ["an unknown bracket type", { koBracketType: "CONSOLATION" }],
    ["an unknown tiebreak stage", { koTiebreakStage: "BULLET" }],
    ["an unknown pairing system", { pairingSystem: "SCHEVENINGEN" }],
    ["a fractional round number", { roundNumber: 1.5 }],
  ])("a round with %s is refused", (_label, round) => {
    expect(ok(withRound(game(), round))).toBe(false);
  });

  it.each([
    ["the grand-final reset", { koBracketType: "GRAND_FINAL_RESET", koRoundIndex: 4 }],
    ["an armageddon sub-round of round 3", { koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 3 }],
    ["the third-place round", { koBracketType: "THIRD_PLACE" }],
    ["a WAM knockout round", { wamPhase: "KO" }],
    ["manual resolutions written as ranks", { koManualResolutions: [{ slotNumber: 1, winnerPlayerRank: 3 }] }],
  ])("a round with %s is accepted", (_label, round) => {
    expect(ok(withRound(game(), round))).toBe(true);
  });

  it.each([
    ["an announced bye by the player", { playerRank: 1, status: "APPROVED", requestedBy: "PLAYER" }],
    ["an automatic missed round of a late entrant", { playerRank: 2, status: "AUTO", requestedBy: "SYSTEM" }],
    ["a ghost player (rank null)", { playerRank: null }],
  ])("an excluded round with %s is accepted", (_label, e) => {
    expect(ok(withRound(game(), { excludedRounds: [e] }))).toBe(true);
  });

  it.each([
    ["an unknown status", { playerRank: 1, status: "MAYBE" }],
    ["an unknown requester", { playerRank: 1, requestedBy: "PARENT" }],
    ["no player key", { status: "AUTO" }],
  ])("an excluded round with %s is refused", (_label, e) => {
    expect(ok(withRound(game(), { excludedRounds: [e] }))).toBe(false);
  });
});

// ─── Team matches ────────────────────────────────────────────────────────────

describe("team matches", () => {
  const withTeams = (tp: Rec) =>
    minimal({
      teams: [
        { startingRank: 1, name: "SK A", members: [{ boardNumber: 1, playerRank: 1 }] },
        { startingRank: 2, name: "SK B", members: [{ boardNumber: 1, playerRank: 2 }] },
      ],
      rounds: [{ roundNumber: 1, status: "COMPLETED", pairings: [], teamPairings: [tp] }],
    });

  it("a team match with its boards is accepted", () => {
    expect(ok(withTeams({ homeTeamRank: 1, awayTeamRank: 2, homeScore: 1, awayScore: 0, boardPairings: [game({ result: "WHITE_WIN", whiteIsHome: true })] }))).toBe(true);
  });

  it("a team bye (no away team) is accepted", () => {
    expect(ok(withTeams({ homeTeamRank: 1, awayTeamRank: null, boardPairings: [] }))).toBe(true);
  });

  it("a board result outside the result codes is refused (the board would fail at restore)", () => {
    expect(ok(withTeams({ homeTeamRank: 1, awayTeamRank: 2, boardPairings: [game({ result: "2.5-1.5" })] }))).toBe(false);
  });

  it.each([[0], [-1], [1.5]])("match number %s is refused (matches are numbered 1..n)", (matchNumber) => {
    expect(ok(withTeams({ homeTeamRank: 1, awayTeamRank: 2, matchNumber }))).toBe(false);
  });

  it("a team without a members array is refused", () => {
    expect(ok(minimal({ teams: [{ startingRank: 1, name: "SK A" }] }))).toBe(false);
  });

  it("a team with an empty roster is accepted (a team whose players were all removed)", () => {
    expect(ok(minimal({ teams: [{ startingRank: 1, name: "SK A", members: [] }] }))).toBe(true);
  });
});

// ─── Stage pipeline ──────────────────────────────────────────────────────────

describe("stage pipeline", () => {
  const withStage = (s: Rec) => minimal({ stages: [{ index: 0, name: "Vorrunde", pairingSystem: "SWISS", ...s }] });

  it.each(STAGE_SYSTEMS.map((s) => [s]))("a stage of %s is accepted", (pairingSystem) => {
    expect(ok(withStage({ pairingSystem }))).toBe(true);
  });

  it("an unknown stage system is refused", () => {
    expect(ok(withStage({ pairingSystem: "MULTI_STAGE" }))).toBe(false);
  });

  it("an unknown stage status is refused", () => {
    expect(ok(withStage({ status: "PAUSED" }))).toBe(false);
  });

  it("a stage without a name is refused", () => {
    expect(ok(minimal({ stages: [{ index: 0, pairingSystem: "SWISS" }] }))).toBe(false);
  });

  it("a grouped stage with team and player slots is accepted", () => {
    expect(
      ok(
        withStage({
          groups: [{ index: 0, label: "A" }, { index: 1, label: "B" }],
          slots: [
            { seed: 1, groupIndex: 0, playerRank: 1 },
            { seed: 2, groupIndex: 1, teamRank: 1 },
          ],
        }),
      ),
    ).toBe(true);
  });

  it("a slot without a seed is refused", () => {
    expect(ok(withStage({ slots: [{ playerRank: 1 }] }))).toBe(false);
  });
});

// ─── Configuration tables ────────────────────────────────────────────────────

describe("configuration tables", () => {
  it.each(Object.values(TiebreakType).map((t) => [t]))("tiebreak %s is accepted", (tiebreakType) => {
    expect(ok(minimal({ tiebreakConfigs: [{ tiebreakType, priority: 1 }] }))).toBe(true);
  });

  it.each([["BUCHHOLZ_CUT_1"], ["buchholz"], ["KOYA_SYSTEM_X"]])("tiebreak %s (not a tiebreak the app has) is refused", (tiebreakType) => {
    expect(ok(minimal({ tiebreakConfigs: [{ tiebreakType, priority: 1 }] }))).toBe(false);
  });

  it.each(Object.values(CategoryType).map((t) => [t]))("category type %s is accepted", (type) => {
    expect(ok(minimal({ categoryConfigs: [{ type, name: "X", maxValue: 18, priority: 1 }] }))).toBe(true);
  });

  it.each([
    ["an unknown category type", { type: "GENDER", name: "W", maxValue: 0, priority: 1 }],
    ["a fractional age limit (the column is an integer)", { type: "AGE", name: "U18", maxValue: 17.5, priority: 1 }],
    ["a fractional lower bound", { type: "RATING", name: "X", maxValue: 1800, minValue: 1400.5, priority: 1 }],
  ])("a category with %s is refused", (_label, c) => {
    expect(ok(minimal({ categoryConfigs: [c] }))).toBe(false);
  });

  it("a grade range with a gender filter is accepted", () => {
    expect(ok(minimal({ categoryConfigs: [{ type: "GRADE", name: "Kl. 5-7", minValue: 5, maxValue: 7, priority: 2, genderFilter: "F" }] }))).toBe(true);
  });

  const layout = (over: Rec = {}) => ({ name: "Aushang", reportType: "STANDINGS", isDefault: false, columns: [], fontSize: 11, fontFamily: "Arial", linesPerPage: 40, ...over });

  it("a report layout is accepted", () => {
    expect(ok(minimal({ reportLayouts: [layout()] }))).toBe(true);
  });

  it.each([
    ["a fractional font size (integer column)", { fontSize: 10.5 }],
    ["fractional lines per page", { linesPerPage: 40.5 }],
    ["isDefault as a string", { isDefault: "true" }],
  ])("a report layout with %s is refused", (_label, over) => {
    expect(ok(minimal({ reportLayouts: [layout(over)] }))).toBe(false);
  });

  it.each([
    ["a prize of 0.50 €", { place: 3, amount: 0.5 }, true],
    ["a fractional place", { place: 1.5, amount: 10 }, false],
    ["an amount as a string", { place: 1, amount: "100" }, false],
  ])("%s → %s", (_label, prize, expected) => {
    expect(ok(minimal({ prizeConfigs: [prize] }))).toBe(expected);
  });

  it.each([
    ["an ISO string", "2026-03-01T10:00:00.000Z", true],
    ["a Date", new Date("2026-03-01T10:00:00Z"), true],
    ["a number", 1700000000000, false],
  ])("a round schedule time as %s → %s", (_label, dateTime, expected) => {
    expect(ok(minimal({ roundSchedules: [{ roundNumber: 1, dateTime }] }))).toBe(expected);
  });

  it("a forbidden pair needs both players", () => {
    expect(ok(minimal({ forbiddenPairs: [{ player1Rank: 1, player2Rank: 2 }] }))).toBe(true);
    expect(ok(minimal({ forbiddenPairs: [{ player1Rank: 1 }] }))).toBe(false);
  });
});

// ─── Self-service state ──────────────────────────────────────────────────────

describe("registrations and check-ins", () => {
  it.each([["PENDING"], ["APPROVED"], ["REJECTED"]])("a registration %s is accepted", (status) => {
    expect(ok(minimal({ registrations: [{ email: "a@b.de", status, playerData: { name: "A" } }] }))).toBe(true);
  });

  it("a registration with an unknown status is refused", () => {
    expect(ok(minimal({ registrations: [{ email: "a@b.de", status: "WAITLIST", playerData: {} }] }))).toBe(false);
  });

  it("a registration without an e-mail is refused", () => {
    expect(ok(minimal({ registrations: [{ status: "PENDING", playerData: {} }] }))).toBe(false);
  });

  it("a team registration pointing at a team rank is accepted", () => {
    expect(ok(minimal({ teamRegistrations: [{ email: "c@d.de", status: "APPROVED", teamData: { name: "SK" }, teamRank: 1 }] }))).toBe(true);
  });

  it("a check-in without a method is refused; with a ghost player (null rank) accepted", () => {
    expect(ok(minimal({ checkIns: [{ playerRank: 1 }] }))).toBe(false);
    expect(ok(minimal({ checkIns: [{ playerRank: null, method: "QR" }] }))).toBe(true);
  });
});

// ─── The tournament row a restore writes ─────────────────────────────────────

describe("buildTournamentData", () => {
  const base = minimal().tournament as Rec;

  it("an older backup without the newer settings gets the documented defaults", () => {
    const t = buildTournamentData(base);
    expect(t).toMatchObject({
      boardCount: 1,
      pointsForRequestedBye: 0.5,
      matchPointsForBye: 0,
      pairingEngine: "BBP_PAIRINGS",
      pairingAlgorithm: "DUTCH",
      visibility: "PUBLISHED",
      autoBackup: true,
      chess960: false,
      chess960Mode: "ROUND",
      koGamesPerMatch: 1,
      koTiebreakPolicy: "MANUAL",
      unratedHandling: "ESTIMATE_REQUIRED",
      resultEntryMode: "ARBITER_APPROVE",
      sortingDisplay: "NATIONAL_RATING",
    });
  });

  it("explicit nulls in nullable settings stay null (not replaced by a default)", () => {
    const t = buildTournamentData({ ...base, clubProtectionUntilRound: null, wamKoQualifyCount: null, unratedDefaultRating: null, koTotalRounds: null });
    expect([t.clubProtectionUntilRound, t.wamKoQualifyCount, t.unratedDefaultRating, t.koTotalRounds]).toEqual([null, null, null, null]);
  });

  it("an explicit null in a non-null setting takes the default (an older export wrote null)", () => {
    const t = buildTournamentData({ ...base, boardCount: null, autoBackup: null, pairingEngine: null });
    expect([t.boardCount, t.autoBackup, t.pairingEngine]).toEqual([1, true, "BBP_PAIRINGS"]);
  });

  it("autoBackup false and zero-point requested byes are kept (falsy, not missing)", () => {
    const t = buildTournamentData({ ...base, autoBackup: false, pointsForRequestedBye: 0, ratingMinForRtg0: 0 });
    expect([t.autoBackup, t.pointsForRequestedBye, t.ratingMinForRtg0]).toEqual([false, 0, 0]);
  });

  it("dates come back as Date objects; an empty string is no date", () => {
    const t = buildTournamentData({ ...base, dateFrom: "2026-03-01T00:00:00.000Z", dateTo: "", cutoffDate: null });
    expect(t.dateFrom).toEqual(new Date("2026-03-01T00:00:00.000Z"));
    expect(t.dateTo).toBeNull();
    expect(t.cutoffDate).toBeNull();
  });

  it("the restore never writes identity, ownership or FIDE-mode columns", () => {
    const t = buildTournamentData({ ...base, id: "X", createdById: "U", publicSlug: "s", fideMode: "ACTIVE", eventId: "E", isTestCopy: true, completedAt: "2026-01-01" }) as Rec;
    for (const key of ["id", "createdById", "publicSlug", "fideMode", "eventId", "isTestCopy", "completedAt"]) expect(t).not.toHaveProperty(key);
  });

  it.each(TOURNAMENT_TYPES.map((t) => [t]))("type %s and its status pass through unchanged", (type) => {
    expect(buildTournamentData({ ...base, type, status: "COMPLETED" })).toMatchObject({ type, status: "COMPLETED" });
  });
});
