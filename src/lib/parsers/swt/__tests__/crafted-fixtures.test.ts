import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GameResult, RoundStatus, TournamentStatus, TournamentType } from "@/generated/prisma/client";
import { parseSwt } from "..";
import { TeamBuilder, craft, type EntrySpec } from "./craft";

/**
 * The crafted `.SWT` binaries under `fixtures/crafted/`, checked in for the
 * e2e api spec (`e2e/tests/api/import/swt-import.spec.ts`), which cannot
 * import `craft()` (the e2e tsconfig has no `@/` alias). This test keeps each
 * file byte-identical to its spec here and pins what the parser reads from
 * it. Regenerate after a spec change with
 * `UPDATE_SWT_FIXTURES=1 npx vitest run src/lib/parsers/swt/__tests__/crafted-fixtures.test.ts`.
 */

const CRAFTED = join(__dirname, "fixtures", "crafted");

function player(n: number, rounds: number): EntrySpec {
  return {
    name: `Crafted${n},Player`,
    dwz: String(2100 - n * 50),
    attributes: n % 2 ? "M" : "W",
    cards: Array.from({ length: rounds }, () => null),
  };
}

/** White `w` vs black `b` (1-based) in round `r` (1-based): result bytes 3 win, 2 draw, 1 loss, 0 none. */
function pair(es: EntrySpec[], r: number, w: number, b: number, board: number, wRes: number, bRes: number): void {
  es[w - 1].cards[r - 1] = { colour: 1, opponent: b, result: wRes, board };
  es[b - 1].cards[r - 1] = { colour: 3, opponent: w, result: bRes, board };
}

/** Entry `p` gets a bye against the dummy entry `dummy`; `result` 0 = the open round's bye. */
function bye(es: EntrySpec[], r: number, p: number, dummy: number, result: number, board: number): void {
  es[p - 1].cards[r - 1] = { colour: 1, opponent: dummy, result, board, noGame: true };
  es[dummy - 1].cards[r - 1] = { colour: 3, opponent: p, result: result === 0 ? 0 : 4 - result, board, noGame: true };
}

/**
 * A Swiss in progress, 6 players, no dummy, 3 rounds planned. Round 1 played
 * (1-4 1:0, 5-2 ½:½, 3-6 0:1), round 2 paired, no result yet (6-1, 2-3, 4-5).
 */
function swissInProgress(): Uint8Array {
  const es = Array.from({ length: 6 }, (_, i) => player(i + 1, 3));
  pair(es, 1, 1, 4, 1, 3, 1);
  pair(es, 1, 5, 2, 2, 2, 2);
  pair(es, 1, 3, 6, 3, 1, 3);
  pair(es, 2, 6, 1, 1, 0, 0);
  pair(es, 2, 2, 3, 2, 0, 0);
  pair(es, 2, 4, 5, 3, 0, 0);
  return craft(es, 3, { roundsPlayed: 1, roundsPaired: 2, title: "Crafted Swiss in progress", startDate: "05.12.2026" });
}

/**
 * A Swiss in progress, 5 players + the "spielfrei" dummy (entry 6), 3 rounds
 * planned. Round 1 played (1-2 1:0, 3-4 ½:½, 5 bye), round 2 paired with no
 * result (5-1, 3-2, 4 bye with result byte 0).
 */
function swissInProgressOpenBye(): Uint8Array {
  const es = [...Array.from({ length: 5 }, (_, i) => player(i + 1, 3)), {
    name: "spielfrei",
    attributes: "     f",
    cards: [null, null, null],
  }];
  pair(es, 1, 1, 2, 1, 3, 1);
  pair(es, 1, 3, 4, 2, 2, 2);
  bye(es, 1, 5, 6, 3, 3);
  pair(es, 2, 5, 1, 1, 0, 0);
  pair(es, 2, 3, 2, 2, 0, 0);
  bye(es, 2, 4, 6, 0, 3);
  return craft(es, 3, { roundsPlayed: 1, roundsPaired: 2, title: "Crafted Swiss open bye", startDate: "05.12.2026" });
}

/**
 * A Swiss team tournament in progress: 4 teams ("Crafted Team 1-4" of 2, 3,
 * 2 and 2 players: player numbers 1-2, 3-5, 6-7, 8-9), 2 boards, 3 rounds
 * planned. Round 1 played (1-2 1½:½, 3-4 1:1), round 2 paired with no result
 * (1-3, 2-4; team 2 plays its reserve, roster place 3, on board 2). Home
 * (team colour 1) has black on board 1.
 */
function swissTeamInProgress(): Uint8Array {
  const b = new TeamBuilder([2, 3, 2, 2], 3, 2);
  b.match(1, 1, 2, 1, [15, 10]).match(1, 3, 4, 2, [5, 15]);
  b.match(2, 1, 3, 1, [0, 0]).match(2, 2, 4, 2, [0, 0], { homeLineup: [3, 5, 4] });
  return b.build({ roundsPlayed: 1, roundsPaired: 2, title: "Crafted Swiss team in progress", startDate: "05.12.2026" });
}

const FILES: Record<string, () => Uint8Array> = {
  "swiss-in-progress.swt": swissInProgress,
  "swiss-in-progress-open-bye.swt": swissInProgressOpenBye,
  "swiss-team-in-progress.swt": swissTeamInProgress,
};

function fixture(name: string): Uint8Array {
  const bytes = FILES[name]();
  const file = join(CRAFTED, name);
  if (process.env.UPDATE_SWT_FIXTURES === "1") writeFileSync(file, bytes);
  expect(existsSync(file), `${name} is missing: generate it (see the header)`).toBe(true);
  expect(new Uint8Array(readFileSync(file)), `${name} is stale: regenerate it (see the header)`).toEqual(bytes);
  return bytes;
}

function parsedTeam(name: string) {
  const result = parseSwt(fixture(name), { fileName: name });
  if (!result.ok) throw new Error(`unexpected refusal: ${result.error.code} ${result.error.message}`);
  if (result.kind !== "team") throw new Error("read as an individual file");
  return result.input;
}

function parsed(name: string) {
  const result = parseSwt(fixture(name), { fileName: name });
  if (!result.ok) throw new Error(`unexpected refusal: ${result.error.code} ${result.error.message}`);
  if (result.kind !== "individual") throw new Error("read as a team file");
  return result.input;
}

const results = (input: ReturnType<typeof parsed>, round: number) =>
  input.rounds[round - 1].pairings.map((p) => [p.whitePairingNumber, p.blackPairingNumber, p.result]);

describe("crafted .SWT fixtures (fixtures/crafted/)", () => {
  it("swiss-in-progress.swt: round 1 completed, round 2 paired and open, IN_PROGRESS with 3 planned rounds", () => {
    const input = parsed("swiss-in-progress.swt");
    expect(input.tournament).toMatchObject({ type: TournamentType.SWISS, rounds: 3, name: "Crafted Swiss in progress" });
    expect(input.players).toHaveLength(6);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
    expect(input.rounds.map((r) => r.status)).toEqual([RoundStatus.COMPLETED, RoundStatus.PAIRED]);
    expect(results(input, 1)).toEqual([
      [1, 4, GameResult.WHITE_WIN],
      [5, 2, GameResult.DRAW],
      [3, 6, GameResult.BLACK_WIN],
    ]);
    expect(results(input, 2)).toEqual([
      [6, 1, GameResult.NOT_PLAYED],
      [2, 3, GameResult.NOT_PLAYED],
      [4, 5, GameResult.NOT_PLAYED],
    ]);
  });

  it("swiss-in-progress-open-bye.swt: the open round's bye (result byte 0) is a full-point bye", () => {
    const input = parsed("swiss-in-progress-open-bye.swt");
    expect(input.players).toHaveLength(5);
    expect(input.players.some((p) => /spielfrei/i.test(p.name))).toBe(false);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
    expect(input.rounds.map((r) => r.status)).toEqual([RoundStatus.COMPLETED, RoundStatus.PAIRED]);
    expect(results(input, 1)).toEqual([
      [1, 2, GameResult.WHITE_WIN],
      [3, 4, GameResult.DRAW],
      [5, null, GameResult.BYE],
    ]);
    expect(results(input, 2)).toEqual([
      [5, 1, GameResult.NOT_PLAYED],
      [3, 2, GameResult.NOT_PLAYED],
      [4, null, GameResult.BYE],
    ]);
  });

  it("swiss-team-in-progress.swt: round 1 completed, round 2 paired and open, IN_PROGRESS", () => {
    const input = parsedTeam("swiss-team-in-progress.swt");
    expect(input.tournament).toMatchObject({
      type: TournamentType.SWISS_TEAM,
      rounds: 3,
      boardCount: 2,
      colorForHome: "BLACK",
      name: "Crafted Swiss team in progress",
    });
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
    expect(input.teams.map((t) => [t.name, t.members])).toEqual([
      ["Crafted Team 1", [1, 2]],
      ["Crafted Team 2", [3, 4, 5]],
      ["Crafted Team 3", [6, 7]],
      ["Crafted Team 4", [8, 9]],
    ]);
    expect(input.rounds.map((r) => r.status)).toEqual([RoundStatus.COMPLETED, RoundStatus.PAIRED]);
    const boards = (round: number) =>
      input.rounds[round - 1].matches.map((m) => [
        m.homeTeam,
        m.awayTeam,
        m.boards.map((b) => `${b.whitePairingNumber}-${b.blackPairingNumber} ${b.result}`),
      ]);
    expect(boards(1)).toEqual([
      [1, 2, ["3-1 BLACK_WIN", "2-4 DRAW"]],
      [3, 4, ["8-6 WHITE_WIN", "7-9 WHITE_WIN"]],
    ]);
    expect(boards(2)).toEqual([
      [1, 3, ["6-1 NOT_PLAYED", "2-7 NOT_PLAYED"]],
      [2, 4, ["8-3 NOT_PLAYED", "5-9 NOT_PLAYED"]],
    ]);
  });
});
