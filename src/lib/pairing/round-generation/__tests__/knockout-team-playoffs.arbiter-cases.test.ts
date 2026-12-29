/**
 * KNOCKOUT_TEAM third-place match and level team matches (D3.5,
 * docs/plans/arbiter-case-decisions.md) as the arbiter runs them: "Generate
 * round", enter the board results, "Generate round" again, until the bracket
 * is decided. Driven end to end through the real planner and persist
 * (dispatch.ts → knockout-team.ts) over the in-memory world of the persist
 * characterization.
 *
 * Expected values from the rules, by hand:
 * - DSB TO H-4.5.3: the semi-final losers play for third place (with
 *   `koThirdPlaceMatch`); its winner is 3rd, its loser 4th; without it both
 *   share 3rd. A withdrawn semi-final loser: no third-place match (the other
 *   one is 3rd); a finalist withdrawn after the semi-finals: the third-place
 *   match is still played, alone (D4.9).
 * - A level team match follows `koTiebreakPolicy`: MANUAL → KO_MATCH_TIED
 *   with the Berlin count (DSB TO H-4.8: board 1 = most points); RAPID /
 *   BLITZ → two team matches on every board, home and away reversed;
 *   ARMAGEDDON → one game on board 1, the first-named team White, a draw goes
 *   to the other team (draw odds for Black).
 * - Neither team played a board (every board a double forfeit, or 0–0 with no
 *   board): no tiebreak match, the arbiter decides (D4.4 for teams).
 * - A level match with a withdrawn team: walkover, no tiebreak (D4.3).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next/server", async () => (await import("./persist-characterization/mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => (await import("./persist-characterization/mocks")).auditMock());
vi.mock("@/lib/notify/round-published", async () =>
  (await import("./persist-characterization/mocks")).roundPublishedMock(),
);
vi.mock("@/lib/pairing/engine", async () => (await import("./persist-characterization/mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./persist-characterization/mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./persist-characterization/mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { db } from "@/lib/db";
import { addTeams, generate, newWorld, type Recording } from "./persist-characterization/harness";
import { installWorld, type RoundRow, type TeamPairingRow, type World } from "./persist-characterization/world";
import { buildBracketRanking, singleEliminationEndUndecided, teamBracketRounds } from "@/lib/knockout/bracket-ranking";
import { koOutcomeChangeBlock, snapshotKoOutcome } from "@/lib/results/ko-later-round";
import { teamRandomGames } from "@/lib/simulation/fill-round";
import { fillRandomResults } from "@/lib/simulation/random-results";

// ─── Helpers ────────────────────────────────────────────

const num = (id: string) => Number(id.replace(/^\D+/, "").split(".")[0]);
const ceilLog2 = (n: number) => Math.ceil(Math.log2(n));

function teamWorld(n: number, fields: Record<string, unknown> = {}, boards = 2): World {
  const world = newWorld(
    "KNOCKOUT_TEAM",
    { koBracketFormat: "SINGLE_ELIMINATION", boardCount: boards, ...fields },
    { rounds: 0 },
  );
  addTeams(world, n, boards);
  return world;
}

const nextNumber = (world: World) => Math.max(0, ...world.rounds.map((r) => r.roundNumber)) + 1;
const gen = (world: World) => generate(world, { nextRoundNumber: nextNumber(world) });
const roundNo = (world: World, n: number) => world.rounds.find((r) => r.roundNumber === n)!;
const latest = (world: World) => world.rounds.reduce((a, b) => (b.roundNumber > a.roundNumber ? b : a));
const matchesOf = (r: RoundRow) => r.teamPairings.filter((tp) => tp.awayTeamId !== null);
const winnerRounds = (world: World) =>
  world.rounds.filter((r) => r.koBracketType === "WINNER" && r.koTiebreakStage === null);
const thirdPlaceRounds = (world: World) => world.rounds.filter((r) => r.koBracketType === "THIRD_PLACE");
const tiebreakRounds = (world: World) => world.rounds.filter((r) => r.koTiebreakStage !== null);
const codeOf = (r: Recording) => (r.body as { code?: string }).code;
const bodyOf = <T>(r: Recording) => r.body as T;

/** One board's outcome from the home team's side: H / A won, D drawn, F double forfeit. */
type Board = "H" | "A" | "D" | "F";

const WHITE_FOR_HOME: Record<Board, string> = { H: "WHITE_WIN", A: "BLACK_WIN", D: "DRAW", F: "DOUBLE_FORFEIT" };
const BLACK_FOR_HOME: Record<Board, string> = { H: "BLACK_WIN", A: "WHITE_WIN", D: "DRAW", F: "DOUBLE_FORFEIT" };
const POINTS: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  NOT_PLAYED: [0, 0],
};

/** Enter a team match's boards (`outcomes[i]` for its i-th board row with an opponent) and its score. */
function playMatch(match: TeamPairingRow, outcomes: readonly Board[]) {
  let i = 0;
  for (const b of match.boardPairings) {
    if (b.blackPlayerId === null) continue;
    const o = outcomes[Math.min(i++, outcomes.length - 1)];
    b.result = (b.whiteIsHome === false ? BLACK_FOR_HOME : WHITE_FOR_HOME)[o];
  }
  let home = 0;
  let away = 0;
  for (const b of match.boardPairings) {
    const [w, k] = POINTS[b.result] ?? [0, 0];
    if (b.whiteIsHome === false) {
      home += k;
      away += w;
    } else {
      home += w;
      away += k;
    }
  }
  match.homeScore = home;
  match.awayScore = away;
}

/** How a match ends: the board outcomes, or "fav" (the better seed wins every board). */
type Decide = (round: RoundRow, match: TeamPairingRow) => readonly Board[] | "fav";

const favourite: Decide = () => "fav";

/** Play every open round with `decide`, then mark it COMPLETED. */
function playOpen(world: World, decide: Decide = favourite) {
  for (const round of world.rounds) {
    if (round.status !== "PAIRED" && round.status !== "IN_PROGRESS") continue;
    for (const m of matchesOf(round)) {
      const d = decide(round, m);
      playMatch(m, d === "fav" ? [num(m.homeTeamId) < num(m.awayTeamId!) ? "H" : "A"] : d);
    }
    round.status = "COMPLETED";
  }
}

/** Generate and play until generation stops answering 201; returns the last answer. */
async function playToEnd(world: World, decide: Decide = favourite): Promise<Recording> {
  for (let i = 0; i < 40; i++) {
    const r = await gen(world);
    if (r.status !== 201) return r;
    playOpen(world, decide);
  }
  throw new Error("bracket did not end");
}

function ranking(world: World): Map<string, number> {
  const withdrawn = new Set(world.teams.filter((t) => !t.active).map((t) => t.id));
  const entries = buildBracketRanking({
    rounds: teamBracketRounds(world.rounds as never),
    koTotalRounds: (world.tournament.koTotalRounds as number | null) ?? null,
    doubleElimination: false,
    grandFinalMode: null,
    withdrawn,
  });
  return new Map(entries.map((e) => [e.playerId, e.rank]));
}

const endUndecided = (world: World) =>
  singleEliminationEndUndecided(teamBracketRounds(world.rounds as never), {
    thirdPlaceMatch: world.tournament.koThirdPlaceMatch === true,
  });

/** The match of a round holding team `id`. */
const matchOf = (r: RoundRow, id: string) => matchesOf(r).find((m) => m.homeTeamId === id || m.awayTeamId === id)!;

// ─── 1. Whole brackets: third place on / off ─────────────

describe("whole team brackets, the better seed wins every board", () => {
  const sizes = Array.from({ length: 31 }, (_, i) => i + 2); // 2..32
  for (const thirdPlace of [false, true]) {
    it.each(sizes)(`%i teams, third place ${thirdPlace ? "on" : "off"}`, async (n) => {
      const world = teamWorld(n, { koThirdPlaceMatch: thirdPlace });
      const end = await playToEnd(world);
      expect(end.status).toBe(200);
      expect(world.tournament.status).toBe("COMPLETED");
      expect(winnerRounds(world)).toHaveLength(ceilLog2(n));
      expect(tiebreakRounds(world)).toHaveLength(0);

      // A third-place match only with two semi-final losers: four or more teams.
      const tp = thirdPlaceRounds(world);
      const expectThird = thirdPlace && n >= 4;
      expect(tp).toHaveLength(expectThird ? 1 : 0);
      const rank = ranking(world);
      expect(rank.get("t1")).toBe(1);
      expect(rank.get("t2")).toBe(2);
      if (n >= 4) {
        if (expectThird) {
          // The final and the third-place match are created together.
          const final = winnerRounds(world).at(-1)!;
          expect(tp[0].roundNumber).toBe(final.roundNumber + 1);
          expect(new Set([tp[0].teamPairings[0].homeTeamId, tp[0].teamPairings[0].awayTeamId])).toEqual(
            new Set(["t3", "t4"]),
          );
          expect(rank.get("t3")).toBe(3);
          expect(rank.get("t4")).toBe(4);
        } else {
          expect(rank.get("t3")).toBe(3);
          expect(rank.get("t4")).toBe(3);
        }
      }
      if (n === 3) expect(rank.get("t3")).toBe(3);
      // The knockout stage engine's rule agrees: the bracket's end is decided.
      expect(endUndecided(world)).toBe(false);
      // Every team has a rank.
      expect(rank.size).toBe(n);
    });
  }

  it("the third-place match is a full team match: every board seated, home and away from the two losers", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true }, 4);
    await gen(world);
    playOpen(world);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(Array.isArray(r.body)).toBe(true);
    expect((r.body as { koBracketType: string }[]).map((x) => x.koBracketType)).toEqual(["WINNER", "THIRD_PLACE"]);
    const tp = thirdPlaceRounds(world)[0];
    expect(tp.koRoundIndex).toBe(0);
    expect(tp.teamPairings).toHaveLength(1);
    expect(tp.teamPairings[0].boardPairings).toHaveLength(4);
    expect(tp.teamPairings[0].koBracketSlot).toBe(1);
  });

  it("before the third-place match is played the bracket's end is not decided", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpen(world);
    await gen(world);
    // Play the final only.
    const final = winnerRounds(world).at(-1)!;
    playMatch(matchesOf(final)[0], ["H"]);
    final.status = "COMPLETED";
    expect(endUndecided(world)).toBe(true);
  });

  it("two games per match: the third-place match has two team matches, home and away reversed", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true, koGamesPerMatch: 2 });
    await gen(world);
    playOpen(world);
    await gen(world);
    const tp = thirdPlaceRounds(world)[0];
    expect(tp.teamPairings).toHaveLength(2);
    const [g1, g2] = [...tp.teamPairings].sort((a, b) => a.koMatchNumber! - b.koMatchNumber!);
    expect(g2.homeTeamId).toBe(g1.awayTeamId);
    expect(g2.awayTeamId).toBe(g1.homeTeamId);
  });

  it("a stored koThirdPlaceMatch=true is honoured (it was ignored before D3.5)", async () => {
    const world = teamWorld(8, { koThirdPlaceMatch: true });
    await playToEnd(world);
    expect(thirdPlaceRounds(world)).toHaveLength(1);
  });
});

// ─── 2. A level team match at every round, every policy ──

const POLICIES = ["MANUAL", "ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL"] as const;
type Policy = (typeof POLICIES)[number];
const CHAIN: Record<Policy, string[]> = {
  MANUAL: [],
  ARMAGEDDON: ["ARMAGEDDON"],
  BLITZ_ARMAGEDDON: ["BLITZ", "ARMAGEDDON"],
  FIDE_FULL: ["RAPID", "BLITZ", "ARMAGEDDON"],
};

/** 1–1 on two boards: the home team wins board 1, the away team board 2. */
const LEVEL: Board[] = ["H", "A"];

describe("a level team match at every round of the bracket, every tiebreak policy", () => {
  for (const n of [2, 4, 8, 16]) {
    const depth = ceilLog2(n);
    for (let k = 0; k < depth; k++) {
      for (const policy of POLICIES) {
        for (const thirdPlace of [false, true]) {
          it(`${n} teams, t1's match of round index ${k} level, ${policy}, third place ${thirdPlace ? "on" : "off"}`, async () => {
            const world = teamWorld(n, { koTiebreakPolicy: policy, koThirdPlaceMatch: thirdPlace });
            // t1's classical match of bracket round k ends level; every tiebreak
            // match is level too (so the chain runs to its end); everything
            // else: the better seed wins.
            const decide: Decide = (round, m) => {
              const t1In = m.homeTeamId === "t1" || m.awayTeamId === "t1";
              if (!t1In || round.koBracketType !== "WINNER") return "fav";
              if (round.koTiebreakStage === null && round.koRoundIndex === k) return LEVEL;
              if (round.koTiebreakStage !== null && round.koTiebreakStage !== "ARMAGEDDON") return ["D"];
              if (round.koTiebreakStage === "ARMAGEDDON") return ["D"];
              return "fav";
            };
            let answer: Recording | null = null;
            const seenStages: string[] = [];
            for (let i = 0; i < 40; i++) {
              const r = await gen(world);
              if (r.status === 409 && codeOf(r) === "KO_MATCH_TIED") {
                answer = r;
                // The arbiter picks the better seed (t1): stored on the chain tail.
                const body = bodyOf<{ roundNumber: number; tiedMatches: { slotNumber: number }[] }>(r);
                roundNo(world, body.roundNumber).koManualResolutions = body.tiedMatches.map((m) => ({
                  slotNumber: m.slotNumber,
                  winnerId: "t1",
                }));
                continue;
              }
              if (r.status !== 201) break;
              const created = latest(world);
              if (created.koTiebreakStage) seenStages.push(created.koTiebreakStage);
              playOpen(world, decide);
            }
            expect(world.tournament.status).toBe("COMPLETED");
            expect(seenStages).toEqual(CHAIN[policy]);
            const rank = ranking(world);
            if (policy === "MANUAL") {
              // The arbiter's pick: t1 goes through and wins everything after.
              expect(answer).not.toBeNull();
              const tied = bodyOf<{ tiedMatches: { whitePlayerId: string; berlin: { white: number; black: number } }[] }>(answer!)
                .tiedMatches[0];
              // Berlin count, two boards (board 1 = 2 points, board 2 = 1): the
              // home team won board 1, the away team board 2 → 2 : 1.
              expect(tied.berlin).toEqual({ white: 2, black: 1 });
              expect(rank.get("t1")).toBe(1);
            } else {
              // Every tiebreak match level, the Armageddon drawn: the away team
              // of the Armageddon game (Black, draw odds) goes through — the
              // classical match's away team.
              const head = winnerRounds(world).find((r) => r.koRoundIndex === k)!;
              const away = matchOf(head, "t1").homeTeamId === "t1" ? matchOf(head, "t1").awayTeamId! : "t1";
              const arm = tiebreakRounds(world).find((r) => r.koTiebreakStage === "ARMAGEDDON")!;
              expect(arm.teamPairings).toHaveLength(1);
              expect(arm.teamPairings[0].boardPairings).toHaveLength(1);
              expect(arm.teamPairings[0].boardPairings[0].whiteIsHome).toBe(true);
              expect(arm.teamPairings[0].awayTeamId).toBe(away);
              expect(arm.koParentRoundNumber).toBe(tiebreakRounds(world).at(-2)?.roundNumber ?? head.roundNumber);
              // t1 (the top seed, always home: slot A) is out in round k; its
              // opponent goes through.
              expect(away).not.toBe("t1");
              const later = world.rounds.filter((r) => r.roundNumber > arm.roundNumber && r.koBracketType === "WINNER");
              expect(later.flatMap((r) => r.teamPairings.flatMap((tp) => [tp.homeTeamId, tp.awayTeamId]))).not.toContain("t1");
              // t1's rank: the final's loser 2nd; a semi-final loser 3rd (it wins
              // the third-place match as the better seed) or sharing 3rd; else
              // the band of round k.
              const expected =
                k === depth - 1 ? 2 : k === depth - 2 ? 3 : 2 ** (depth - 1 - k) + 1;
              expect(rank.get("t1")).toBe(expected);
            }
            expect(endUndecided(world)).toBe(false);
            expect(rank.size).toBe(n);
          });
        }
      }
    }
  }
});

// ─── 3. Tiebreak rounds: their shape ─────────────────────

describe("the tiebreak sub-round of a level team match", () => {
  async function levelSemi(policy: Policy, boards = 2, fields: Record<string, unknown> = {}) {
    const world = teamWorld(4, { koTiebreakPolicy: policy, ...fields }, boards);
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of matchesOf(r1)) {
      playMatch(m, m.homeTeamId === "t1" ? (boards === 4 ? ["H", "A", "H", "A"] : LEVEL) : ["H"]);
    }
    r1.status = "COMPLETED";
    return world;
  }

  it.each([
    ["FIDE_FULL", "RAPID"],
    ["BLITZ_ARMAGEDDON", "BLITZ"],
  ] as const)("%s: %s, two team matches on every board with the unchanged lineups", async (policy, stage) => {
    const world = await levelSemi(policy, 4);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(bodyOf<{ tiebreakRoundCreated: boolean; stage: string; gamesPerMatch: number }>(r)).toMatchObject({
      tiebreakRoundCreated: true,
      stage,
      gamesPerMatch: 2,
    });
    const tb = roundNo(world, 2);
    expect(tb.koTiebreakStage).toBe(stage);
    expect(tb.koParentRoundNumber).toBe(1);
    expect(tb.koBracketType).toBe("WINNER");
    expect(tb.koRoundIndex).toBe(0);
    expect(tb.teamPairings).toHaveLength(2);
    const [g1, g2] = [...tb.teamPairings].sort((a, b) => a.koMatchNumber! - b.koMatchNumber!);
    expect([g1.homeTeamId, g1.awayTeamId]).toEqual(["t1", "t4"]);
    expect([g2.homeTeamId, g2.awayTeamId]).toEqual(["t4", "t1"]);
    for (const g of [g1, g2]) {
      expect(g.koBracketSlot).toBe(1);
      expect(g.boardPairings).toHaveLength(4);
      // Unchanged lineup: board b of each team is its b-th player.
      for (const b of g.boardPairings) {
        const homePlayer = b.whiteIsHome ? b.whitePlayerId : b.blackPlayerId;
        expect(homePlayer).toBe(`${g.homeTeamId}.${b.boardNumber}`);
      }
    }
    // Only the level slot gets a tiebreak match; the decided t2-t3 does not.
    expect(tb.teamPairings.some((tp) => tp.homeTeamId === "t2" || tp.awayTeamId === "t2")).toBe(false);
  });

  it("ARMAGEDDON: one game on board 1, t1 (the first-named team) White, t4 Black", async () => {
    const world = await levelSemi("ARMAGEDDON", 4);
    const r = await gen(world);
    expect(bodyOf<{ stage: string; gamesPerMatch: number }>(r)).toMatchObject({ stage: "ARMAGEDDON", gamesPerMatch: 1 });
    const tb = roundNo(world, 2);
    expect(tb.teamPairings).toHaveLength(1);
    const [board] = tb.teamPairings[0].boardPairings;
    expect(tb.teamPairings[0].boardPairings).toHaveLength(1);
    expect(board).toMatchObject({ boardNumber: 1, whitePlayerId: "t1.1", blackPlayerId: "t4.1", whiteIsHome: true });
  });

  it("ARMAGEDDON with colorForHome BLACK: the Armageddon still gives the first-named team White", async () => {
    const world = await levelSemi("ARMAGEDDON", 2, { colorForHome: "BLACK" });
    await gen(world);
    const [board] = roundNo(world, 2).teamPairings[0].boardPairings;
    expect(board).toMatchObject({ whitePlayerId: "t1.1", blackPlayerId: "t4.1", whiteIsHome: true });
  });

  it.each([
    ["D", "t4"],
    ["H", "t1"],
    ["A", "t4"],
  ] as const)("ARMAGEDDON board %s → %s plays the final", async (outcome, finalist) => {
    const world = await levelSemi("ARMAGEDDON");
    await gen(world);
    playOpen(world, () => [outcome]);
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = roundNo(world, 3);
    expect(final.koRoundIndex).toBe(1);
    expect(new Set([final.teamPairings[0].homeTeamId, final.teamPairings[0].awayTeamId])).toEqual(
      new Set([finalist, "t2"]),
    );
  });

  it("BLITZ won by t4 over the two matches (1.5 : 2.5): t4 plays the final, no Armageddon", async () => {
    const world = await levelSemi("BLITZ_ARMAGEDDON");
    await gen(world);
    const tb = roundNo(world, 2);
    const [g1, g2] = [...tb.teamPairings].sort((a, b) => a.koMatchNumber! - b.koMatchNumber!);
    playMatch(g1, ["D", "D"]); // t1 home: 1 : 1
    playMatch(g2, ["H", "D"]); // t4 home: t4 1.5 : 0.5
    tb.status = "COMPLETED";
    const r = await gen(world);
    expect(r.status).toBe(201);
    const next = latest(world);
    expect(next.koTiebreakStage).toBeNull();
    expect(new Set([next.teamPairings[0].homeTeamId, next.teamPairings[0].awayTeamId])).toEqual(new Set(["t4", "t2"]));
  });

  it("the tiebreak answers in the team wording for the toast (team matches, not games)", async () => {
    const world = await levelSemi("FIDE_FULL");
    const r = await gen(world);
    expect(bodyOf<{ koTiebreakStage: string; koParentRoundNumber: number }>(r)).toMatchObject({
      koTiebreakStage: "RAPID",
      koParentRoundNumber: 1,
    });
  });

  it("a short team: the tiebreak board it cannot staff is lost by forfeit, as in the classical match", async () => {
    const world = await levelSemi("BLITZ_ARMAGEDDON");
    world.players.find((p) => p.id === "t4.2")!.active = false;
    for (const t of world.teams) for (const m of t.members as { player: { id: string; active: boolean } }[]) {
      if (m.player.id === "t4.2") m.player.active = false;
    }
    await gen(world);
    const tb = roundNo(world, 2);
    for (const g of tb.teamPairings) {
      const b2 = g.boardPairings.find((b) => b.boardNumber === 2)!;
      expect(b2.blackPlayerId).toBeNull();
      expect(b2.result).toBe("WHITE_WIN_FORFEIT");
      // t1's player sits there and wins it.
      expect(b2.whitePlayerId).toBe("t1.2");
    }
  });

  it("a short team in the Armageddon: board 1 is still seated (the reserve moves up)", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" }, 2);
    // t4 has a reserve on board 3; its board-1 player withdrew.
    world.teams[3].members.push({
      teamId: "t4",
      playerId: "t4.3",
      boardNumber: 3,
      player: { id: "t4.3", active: true, ratingNational: 1000, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null },
    });
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of matchesOf(r1)) playMatch(m, m.homeTeamId === "t1" ? LEVEL : ["H"]);
    r1.status = "COMPLETED";
    (world.teams[3].members[0] as { player: { active: boolean } }).player.active = false;
    await gen(world);
    const [board] = roundNo(world, 2).teamPairings[0].boardPairings;
    expect(board).toMatchObject({ boardNumber: 1, whitePlayerId: "t1.1", blackPlayerId: "t4.2" });
  });
});

// ─── 4. MANUAL: the Berlin count in the answer ────────────

describe("MANUAL policy: KO_MATCH_TIED carries the Berlin count (DSB TO H-4.8)", () => {
  async function tied(boards: number, outcomes: Board[], fields: Record<string, unknown> = {}) {
    const world = teamWorld(4, { koTiebreakPolicy: "MANUAL", ...fields }, boards);
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of matchesOf(r1)) playMatch(m, m.homeTeamId === "t1" ? outcomes : ["H"]);
    r1.status = "COMPLETED";
    return { world, r: await gen(world) };
  }

  it.each<[number, Board[], { white: number; black: number }]>([
    // 4 boards (4-3-2-1): t1 wins boards 1 and 3, t4 boards 2 and 4 → 4+2 : 3+1.
    [4, ["H", "A", "H", "A"], { white: 6, black: 4 }],
    // t1 wins boards 3 and 4, t4 boards 1 and 2 → 2+1 : 4+3.
    [4, ["A", "A", "H", "H"], { white: 3, black: 7 }],
    // All drawn → 5 : 5 (still level: blitz or lot by the regulations).
    [4, ["D", "D", "D", "D"], { white: 5, black: 5 }],
    // Board 1 drawn, t1 board 2, t4 board 3, board 4 drawn → 2+3+0.5 : 2+2+0.5.
    [4, ["D", "H", "A", "D"], { white: 5.5, black: 4.5 }],
    // 2 boards (2-1).
    [2, ["H", "A"], { white: 2, black: 1 }],
    [2, ["A", "H"], { white: 1, black: 2 }],
    [2, ["D", "D"], { white: 1.5, black: 1.5 }],
    // 6 boards (6-5-4-3-2-1): t1 boards 1, 2, 6; t4 boards 3, 4, 5 → 6+5+1 : 4+3+2.
    [6, ["H", "H", "A", "A", "A", "H"], { white: 12, black: 9 }],
    // 8 boards: t1 the odd boards (8+6+4+2), t4 the even ones (7+5+3+1).
    [8, ["H", "A", "H", "A", "H", "A", "H", "A"], { white: 20, black: 16 }],
  ])("%i boards %j → %j", async (boards, outcomes, berlin) => {
    const { r } = await tied(boards, outcomes);
    expect(r.status).toBe(409);
    expect(codeOf(r)).toBe("KO_MATCH_TIED");
    expect(bodyOf<{ tiedMatches: unknown[] }>(r).tiedMatches).toEqual([
      { slotNumber: 1, whitePlayerId: "t1", blackPlayerId: "t4", berlin },
    ]);
    expect(bodyOf<{ error: string }>(r).error).toContain("koMatchTiedNeedsResolution");
  });

  it("two games per match: the Berlin count adds both team matches, by team (not by home side)", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "MANUAL", koGamesPerMatch: 2 }, 2);
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of matchesOf(r1)) {
      const t1Match = m.homeTeamId === "t1" || m.awayTeamId === "t1";
      if (!t1Match) {
        playMatch(m, [num(m.homeTeamId) < num(m.awayTeamId!) ? "H" : "A"]);
        continue;
      }
      // Game 1 (t1 home): t1 wins board 1 (2 points). Game 2 (t4 home): t4 wins board 1 (2 points), draw board 2.
      playMatch(m, m.homeTeamId === "t1" ? ["H", "D"] : ["H", "D"]);
    }
    r1.status = "COMPLETED";
    const r = await gen(world);
    // Board points: game 1 t1 1.5 : 0.5, game 2 t4 1.5 : 0.5 → 2 : 2 level.
    expect(codeOf(r)).toBe("KO_MATCH_TIED");
    // Berlin: game 1 t1 2 + 0.5, t4 0.5; game 2 t4 2 + 0.5, t1 0.5 → 3 : 3.
    expect(bodyOf<{ tiedMatches: { berlin: unknown }[] }>(r).tiedMatches[0].berlin).toEqual({ white: 3, black: 3 });
  });

  it("the arbiter's pick for the away team: t4 plays the final", async () => {
    const { world } = await tied(2, LEVEL);
    roundNo(world, 1).koManualResolutions = [{ slotNumber: 1, winnerId: "t4" }];
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = latest(world);
    expect(new Set([final.teamPairings[0].homeTeamId, final.teamPairings[0].awayTeamId])).toEqual(new Set(["t4", "t2"]));
  });

  it("no tiebreak round is created under MANUAL", async () => {
    const { world } = await tied(2, LEVEL);
    expect(world.rounds).toHaveLength(1);
  });
});

// ─── 5. Neither team played: no tiebreak match ────────────

describe("a level team match neither team played (D4.4 for teams)", () => {
  for (const policy of POLICIES) {
    for (const n of [4, 8]) {
      it(`${policy}, ${n} teams: every board a double forfeit → KO_MATCH_TIED (koMatchDoubleForfeit), no tiebreak round`, async () => {
        const world = teamWorld(n, { koTiebreakPolicy: policy });
        await gen(world);
        const r1 = roundNo(world, 1);
        for (const m of matchesOf(r1)) playMatch(m, m.homeTeamId === "t1" ? ["F", "F"] : ["H"]);
        r1.status = "COMPLETED";
        const r = await gen(world);
        expect(r.status).toBe(409);
        expect(codeOf(r)).toBe("KO_MATCH_TIED");
        const body = bodyOf<{ tiedMatches: { slotNumber: number; berlin: unknown }[]; error: string }>(r);
        expect(body.tiedMatches).toHaveLength(1);
        expect(body.tiedMatches[0].berlin).toEqual({ white: 0, black: 0 });
        expect(body.error).toContain(policy === "MANUAL" ? "koMatch" : "koMatchDoubleForfeit");
        if (policy !== "MANUAL") expect(body.error).toContain("koMatchDoubleForfeit");
        expect(world.rounds).toHaveLength(1);
        // The arbiter decides; the bracket goes on.
        r1.koManualResolutions = [{ slotNumber: body.tiedMatches[0].slotNumber, winnerId: "t1" }];
        expect((await gen(world)).status).toBe(201);
      });
    }
  }

  it.each(POLICIES.filter((p) => p !== "MANUAL"))("%s: a 0-0 match without board rows → the arbiter decides", async (policy) => {
    const world = teamWorld(4, { koTiebreakPolicy: policy });
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of matchesOf(r1)) {
      if (m.homeTeamId === "t1") {
        m.boardPairings = [];
        m.homeScore = 0;
        m.awayScore = 0;
      } else playMatch(m, ["H"]);
    }
    r1.status = "COMPLETED";
    const r = await gen(world);
    expect(codeOf(r)).toBe("KO_MATCH_TIED");
    expect(bodyOf<{ error: string }>(r).error).toContain("koMatchDoubleForfeit");
  });

  it("one board played, one double forfeit (0.5 : 0.5): a sporting tie, broken by the tiebreak", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    const r1 = roundNo(world, 1);
    for (const m of matchesOf(r1)) playMatch(m, m.homeTeamId === "t1" ? ["D", "F"] : ["H"]);
    r1.status = "COMPLETED";
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(latest(world).koTiebreakStage).toBe("ARMAGEDDON");
  });

  it("a double-forfeited Armageddon board goes to the away team (Black, draw odds) — as the individual Armageddon", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    playOpen(world, () => ["F"]);
    const r = await gen(world);
    expect(r.status).toBe(201);
    const final = latest(world);
    expect(new Set([final.teamPairings[0].homeTeamId, final.teamPairings[0].awayTeamId])).toEqual(new Set(["t4", "t2"]));
  });
});

// ─── 6. The third-place match level ───────────────────────

describe("a level third-place match", () => {
  async function toThirdPlace(policy: Policy, n = 4) {
    const world = teamWorld(n, { koTiebreakPolicy: policy, koThirdPlaceMatch: true });
    for (let i = 0; i < 10; i++) {
      const r = await gen(world);
      expect(r.status).toBe(201);
      if (thirdPlaceRounds(world).length > 0) break;
      playOpen(world);
    }
    // The final: favourite; the third-place match: level.
    playOpen(world, (round) => (round.koBracketType === "THIRD_PLACE" ? LEVEL : "fav"));
    return world;
  }

  for (const n of [4, 8, 16]) {
    for (const policy of POLICIES) {
      it(`${n} teams, ${policy}`, async () => {
        const world = await toThirdPlace(policy, n);
        const tp = thirdPlaceRounds(world)[0];
        const home = tp.teamPairings[0].homeTeamId;
        const away = tp.teamPairings[0].awayTeamId!;
        const stages: string[] = [];
        let tied: Recording | null = null;
        for (let i = 0; i < 10; i++) {
          const r = await gen(world);
          if (codeOf(r) === "KO_MATCH_TIED") {
            tied = r;
            const body = bodyOf<{ roundNumber: number; tiedMatches: { slotNumber: number }[] }>(r);
            roundNo(world, body.roundNumber).koManualResolutions = [{ slotNumber: body.tiedMatches[0].slotNumber, winnerId: home }];
            continue;
          }
          if (r.status !== 201) {
            expect(r.status).toBe(200);
            break;
          }
          const created = latest(world);
          expect(created.koBracketType).toBe("THIRD_PLACE");
          expect(created.koParentRoundNumber).not.toBeNull();
          stages.push(created.koTiebreakStage!);
          playOpen(world, () => ["D"]);
        }
        expect(stages).toEqual(CHAIN[policy]);
        expect(world.tournament.status).toBe("COMPLETED");
        const rank = ranking(world);
        expect(rank.get("t1")).toBe(1);
        expect(rank.get("t2")).toBe(2);
        if (policy === "MANUAL") {
          expect(bodyOf<{ tiedMatches: { berlin: unknown }[] }>(tied!).tiedMatches[0].berlin).toEqual({ white: 2, black: 1 });
          expect(rank.get(home)).toBe(3);
          expect(rank.get(away)).toBe(4);
        } else {
          // A drawn Armageddon: the away team (Black) is third.
          expect(rank.get(away)).toBe(3);
          expect(rank.get(home)).toBe(4);
        }
        expect(endUndecided(world)).toBe(false);
      });
    }
  }

  it("the final level too: the final's tiebreak comes first, then the third-place match's", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON", koThirdPlaceMatch: true });
    await gen(world);
    playOpen(world);
    await gen(world);
    playOpen(world, () => LEVEL);
    expect(endUndecided(world)).toBe(true);
    await gen(world);
    expect(latest(world)).toMatchObject({ koBracketType: "WINNER", koTiebreakStage: "ARMAGEDDON" });
    playOpen(world, () => ["H"]);
    await gen(world);
    expect(latest(world)).toMatchObject({ koBracketType: "THIRD_PLACE", koTiebreakStage: "ARMAGEDDON" });
    playOpen(world, () => ["A"]);
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
  });
});

// ─── 7. Withdrawn teams ───────────────────────────────────

describe("withdrawn teams and the team playoffs", () => {
  it.each(POLICIES)("%s: a level match with a withdrawn team is a walkover (no tiebreak, no pick)", async (policy) => {
    const world = teamWorld(4, { koTiebreakPolicy: policy });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    world.teams.find((t) => t.id === "t4")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(201);
    const next = latest(world);
    expect(next.koTiebreakStage).toBeNull();
    expect(new Set([next.teamPairings[0].homeTeamId, next.teamPairings[0].awayTeamId])).toEqual(new Set(["t1", "t2"]));
  });

  it("both teams of a level match withdrawn: nobody goes through from it", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    world.teams.find((t) => t.id === "t1")!.active = false;
    world.teams.find((t) => t.id === "t4")!.active = false;
    const r = await gen(world);
    // t2 is the only team left: the bracket is decided.
    expect(r.status).toBe(200);
  });

  it("a semi-final loser withdrew: no third-place match; the other loser is 3rd", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpen(world);
    world.teams.find((t) => t.id === "t4")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(thirdPlaceRounds(world)).toHaveLength(0);
    playOpen(world);
    expect((await gen(world)).status).toBe(200);
    const rank = ranking(world);
    expect(rank.get("t3")).toBe(3);
  });

  it("a finalist withdrew after the semi-finals: the third-place match is still played, alone (D4.9)", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpen(world);
    world.teams.find((t) => t.id === "t2")!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(latest(world).koBracketType).toBe("THIRD_PLACE");
    expect(winnerRounds(world)).toHaveLength(1);
    playOpen(world);
    const end = await gen(world);
    expect(end.status).toBe(200);
    expect(world.tournament.status).toBe("COMPLETED");
    // Never paired twice.
    expect(thirdPlaceRounds(world)).toHaveLength(1);
    const rank = ranking(world);
    expect(rank.get("t1")).toBe(1);
    expect(rank.get("t3")).toBe(3);
    expect(rank.get("t4")).toBe(4);
  });

  it("a finalist withdrew and the lone third-place match is level: its tiebreak before the bracket is decided", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true, koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world);
    world.teams.find((t) => t.id === "t2")!.active = false;
    await gen(world);
    playOpen(world, () => LEVEL);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(latest(world)).toMatchObject({ koBracketType: "THIRD_PLACE", koTiebreakStage: "ARMAGEDDON" });
  });

  it("a team withdrew during a level third-place match: walkover for the other one", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true, koTiebreakPolicy: "FIDE_FULL" });
    await gen(world);
    playOpen(world);
    await gen(world);
    playOpen(world, (round) => (round.koBracketType === "THIRD_PLACE" ? LEVEL : "fav"));
    const tp = thirdPlaceRounds(world)[0].teamPairings[0];
    world.teams.find((t) => t.id === tp.homeTeamId)!.active = false;
    const r = await gen(world);
    expect(r.status).toBe(200);
    expect(ranking(world).get(tp.awayTeamId!)).toBe(3);
  });

  it("a team withdrawn while its tiebreak match is paired: the match stays (the arbiter scores the forfeit)", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "BLITZ_ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    const tb = latest(world);
    world.teams.find((t) => t.id === "t4")!.active = false;
    expect(tb.teamPairings).toHaveLength(2);
    expect(tb.status).toBe("PAIRED");
  });
});

// ─── 8. Delete / regenerate after a tiebreak ──────────────

describe("deleting rounds after a tiebreak and generating again", () => {
  it("deleting the tiebreak round and generating again pairs the same tiebreak", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "FIDE_FULL" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    const first = structuredClone(latest(world));
    world.rounds = world.rounds.filter((r) => r.roundNumber !== first.roundNumber);
    await gen(world);
    const again = latest(world);
    expect(again.koTiebreakStage).toBe(first.koTiebreakStage);
    expect(again.koParentRoundNumber).toBe(first.koParentRoundNumber);
    expect(again.teamPairings.map((tp) => [tp.homeTeamId, tp.awayTeamId, tp.koMatchNumber])).toEqual(
      first.teamPairings.map((tp) => [tp.homeTeamId, tp.awayTeamId, tp.koMatchNumber]),
    );
  });

  it("deleting the final and third-place match after the semi-finals: generating again pairs both again", async () => {
    const world = teamWorld(8, { koThirdPlaceMatch: true });
    for (let i = 0; i < 3; i++) {
      await gen(world);
      if (thirdPlaceRounds(world).length === 0) playOpen(world);
    }
    const n = winnerRounds(world).at(-1)!.roundNumber;
    world.rounds = world.rounds.filter((r) => r.roundNumber < n);
    const r = await gen(world);
    expect(r.status).toBe(201);
    expect(winnerRounds(world).at(-1)!.roundNumber).toBe(n);
    expect(thirdPlaceRounds(world)[0].roundNumber).toBe(n + 1);
  });

  it("deleting a decided Armageddon round: the classical match is level again and gets its Armageddon again", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    playOpen(world, () => ["H"]);
    world.rounds = world.rounds.filter((r) => r.roundNumber !== 2);
    await gen(world);
    expect(latest(world)).toMatchObject({ roundNumber: 2, koTiebreakStage: "ARMAGEDDON" });
  });
});

// ─── 9. A correction that flips a winner after the next round (KO_RESULT_LATER_ROUND) ──

describe("KO_RESULT_LATER_ROUND with team tiebreak chains and the third-place match", () => {
  function markSystem(world: World) {
    for (const r of world.rounds) (r as Record<string, unknown>).pairingSystem = "KNOCKOUT_TEAM";
  }

  async function flip(world: World, roundNumber: number, edit: () => void) {
    installWorld(world);
    markSystem(world);
    const tx = db as never;
    const snapshot = await snapshotKoOutcome(tx, roundNo(world, roundNumber).id);
    edit();
    return koOutcomeChangeBlock(tx, snapshot);
  }

  it("an Armageddon result flipped after the final was paired from it → blocked", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    playOpen(world, () => ["H"]); // t1 wins the Armageddon
    await gen(world); // final t1 v t2 (round 3)
    const block = await flip(world, 2, () => playMatch(roundNo(world, 2).teamPairings[0], ["A"]));
    expect(block?.code).toBe("KO_RESULT_LATER_ROUND");
    expect(block?.params).toMatchObject({ roundNumber: 2, laterRound: 3 });
  });

  it("an Armageddon correction that keeps the winner (H → H) stays free", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    playOpen(world, () => ["H"]);
    await gen(world);
    expect(await flip(world, 2, () => playMatch(roundNo(world, 2).teamPairings[0], ["H"]))).toBeNull();
  });

  it("a semi-final flipped after the final and the third-place match were paired → blocked (the latest round named)", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpen(world);
    await gen(world); // final 2, third place 3
    const block = await flip(world, 1, () => playMatch(matchOf(roundNo(world, 1), "t1"), ["A", "A"]));
    expect(block?.code).toBe("KO_RESULT_LATER_ROUND");
    expect(block?.params).toMatchObject({ roundNumber: 1, laterRound: 2, latestRound: 3 });
  });

  it("the final corrected while the third-place match is paired: free (no round was paired from the final)", async () => {
    const world = teamWorld(4, { koThirdPlaceMatch: true });
    await gen(world);
    playOpen(world);
    await gen(world);
    playOpen(world);
    expect(await flip(world, 2, () => playMatch(roundNo(world, 2).teamPairings[0], ["A", "A"]))).toBeNull();
  });
});

// ─── 10. Simulation: random results for a team tiebreak round ──

describe("fill with random results: team tiebreak rounds", () => {
  it("an Armageddon round's single board gets a decisive or drawn result; a level match is avoided when asked", async () => {
    const world = teamWorld(4, { koTiebreakPolicy: "ARMAGEDDON" });
    await gen(world);
    playOpen(world, (_r, m) => (m.homeTeamId === "t1" ? LEVEL : "fav"));
    await gen(world);
    const arm = latest(world);
    const games = teamRandomGames(
      arm.teamPairings.map((tp) => ({
        ...tp,
        boardPairings: tp.boardPairings.map((b) => ({ ...b, whitePlayer: null, blackPlayer: null })),
        homeTeam: { members: world.teams.find((t) => t.id === tp.homeTeamId)!.members as { playerId: string }[] },
        awayTeam: { members: world.teams.find((t) => t.id === tp.awayTeamId)!.members as { playerId: string }[] },
      })) as never,
      true,
    );
    expect(games).toHaveLength(1);
    for (let seed = 1; seed <= 20; seed++) {
      const out = fillRandomResults(games, { seed, avoidTies: true });
      expect(out).toHaveLength(1);
      expect(out[0].result).not.toBe("DRAW");
    }
  });
});
