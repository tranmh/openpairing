/**
 * Result entry around a team knockout tiebreak (D3.5,
 * docs/plans/arbiter-case-decisions.md), as the arbiter meets it after the
 * tiebreak sub-round exists — mirrored against the individual KNOCKOUT, which
 * runs through the same code (`ko-later-round.ts`, `force-complete.ts`,
 * `round-status.ts`, `delete-round.ts`, `push/compose.ts`):
 *
 * - correcting the CLASSICAL match after its tiebreak: the chain is read as a
 *   whole (classical + tiebreak scores, a level Armageddon to Black); a
 *   correction that changes who went through while a later round holds a
 *   team of the match is KO_RESULT_LATER_ROUND; one that keeps the winner,
 *   or comes while no later round exists, is free (the way out: delete the
 *   tiebreak round — the latest — and generate again);
 * - forcing a tiebreak round complete: every open board gets the forced
 *   result (a team match is never decided early), the round completes;
 * - deleting: KNOCKOUT_TEAM has the KNOCKOUT policy (one round, the latest);
 * - push: a tiebreak round is labelled as a bracket round; the followed team
 *   gets its match; a player on the Armageddon board gets board 1 and White.
 *
 * Kiosk anonymous submit: refused for every team tournament
 * (`submitNotAvailableForTeam`, pinned in
 * app/api/public/tournaments/[slugOrId]/kiosk/submit-result/__tests__/submit-result-guards.test.ts),
 * so team tiebreak boards are entered by the arbiter only.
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
import { koOutcomeChangeBlock, snapshotKoOutcome } from "@/lib/results/ko-later-round";
import { openTeamBoards } from "@/lib/results/force-complete";
import { teamRoundStatusAfterEntry } from "@/lib/results/round-status";
import { roundDeletionPolicy } from "@/lib/rounds/delete-round";
import { composeRoundMessages, pushRoundLabel, type PushRoundView } from "@/lib/push/compose";
import { addPlayers, addTeams, generate, newWorld } from "./persist-characterization/harness";
import { installWorld, type RoundRow, type TeamPairingRow, type World } from "./persist-characterization/world";

// ─── Team world helpers ─────────────────────────────────

type Board = "H" | "A" | "D";
const WHITE_FOR_HOME: Record<Board, string> = { H: "WHITE_WIN", A: "BLACK_WIN", D: "DRAW" };
const BLACK_FOR_HOME: Record<Board, string> = { H: "BLACK_WIN", A: "WHITE_WIN", D: "DRAW" };
const POINTS: Record<string, [number, number]> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  DOUBLE_FORFEIT: [0, 0],
  NOT_PLAYED: [0, 0],
};

/** Enter a team match board by board (`outcomes[i]` for its i-th board), and its score. */
function playMatch(match: TeamPairingRow, outcomes: readonly Board[]) {
  match.boardPairings.forEach((b, i) => {
    if (b.blackPlayerId === null) return;
    const o = outcomes[Math.min(i, outcomes.length - 1)];
    b.result = (b.whiteIsHome === false ? BLACK_FOR_HOME : WHITE_FOR_HOME)[o];
  });
  let home = 0;
  let away = 0;
  for (const b of match.boardPairings) {
    const [w, k] = POINTS[b.result] ?? [0, 0];
    home += b.whiteIsHome === false ? k : w;
    away += b.whiteIsHome === false ? w : k;
  }
  match.homeScore = home;
  match.awayScore = away;
}

const matches = (r: RoundRow) => r.teamPairings.filter((tp) => tp.awayTeamId !== null);
const roundNo = (world: World, n: number) => world.rounds.find((r) => r.roundNumber === n)!;
const nextNumber = (world: World) => Math.max(0, ...world.rounds.map((r) => r.roundNumber)) + 1;
const gen = (world: World) => generate(world, { nextRoundNumber: nextNumber(world) });

function complete(world: World, n: number) {
  roundNo(world, n).status = "COMPLETED";
}

/**
 * Four teams, two boards, ARMAGEDDON policy. Round 1: t1–t4 level 1–1, t2
 * beats t3. Round 2: the Armageddon t1 (White) – t4 on board 1.
 */
async function armageddonWorld() {
  const world = newWorld("KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION", koTiebreakPolicy: "ARMAGEDDON", boardCount: 2 }, { rounds: 0 });
  addTeams(world, 4, 2);
  await gen(world);
  const r1 = roundNo(world, 1);
  const level = matches(r1).find((m) => m.homeTeamId === "t1" || m.awayTeamId === "t1")!;
  expect(level.homeTeamId).toBe("t1");
  playMatch(level, ["H", "A"]); // 1–1
  const other = matches(r1).find((m) => m !== level)!;
  playMatch(other, [other.homeTeamId === "t2" ? "H" : "A"]);
  complete(world, 1);
  expect((await gen(world)).status).toBe(201);
  const arm = roundNo(world, 2);
  expect(arm.koTiebreakStage).toBe("ARMAGEDDON");
  return { world, level, arm: arm.teamPairings[0] };
}

async function correction(world: World, roundNumber: number, edit: () => void) {
  installWorld(world);
  for (const r of world.rounds) (r as Record<string, unknown>).pairingSystem ??= world.tournament.type;
  const tx = db as never;
  const snapshot = await snapshotKoOutcome(tx, roundNo(world, roundNumber).id);
  edit();
  return koOutcomeChangeBlock(tx, snapshot);
}

// ─── 1. Correcting the classical match after its tiebreak ───

describe("a correction of the classical team match after its tiebreak sub-round", () => {
  it("Armageddon drawn (t4 through, final paired), classical corrected 1–1 → 2–0 for t1: the chain now gives t1 (2.5–0.5) → KO_RESULT_LATER_ROUND", async () => {
    const { world, level, arm } = await armageddonWorld();
    playMatch(arm, ["D"]);
    complete(world, 2);
    expect((await gen(world)).status).toBe(201); // final t4 – t2, round 3
    expect(matches(roundNo(world, 3)).flatMap((m) => [m.homeTeamId, m.awayTeamId]).sort()).toEqual(["t2", "t4"]);
    const block = await correction(world, 1, () => playMatch(level, ["H", "H"]));
    expect(block?.code).toBe("KO_RESULT_LATER_ROUND");
    expect(block?.params).toMatchObject({ roundNumber: 1, laterRound: 3 });
  });

  it("Armageddon drawn, classical corrected 1–1 → 0–2 for t4: t4 still through → free", async () => {
    const { world, level, arm } = await armageddonWorld();
    playMatch(arm, ["D"]);
    complete(world, 2);
    await gen(world);
    expect(await correction(world, 1, () => playMatch(level, ["A", "A"]))).toBeNull();
  });

  it("Armageddon won by t1, classical corrected to ½–½ on both boards (still level): t1 still through → free", async () => {
    const { world, level, arm } = await armageddonWorld();
    playMatch(arm, ["H"]);
    complete(world, 2);
    await gen(world);
    expect(await correction(world, 1, () => playMatch(level, ["D", "D"]))).toBeNull();
  });

  it("the Armageddon round itself corrected D → t1 wins after the final: KO_RESULT_LATER_ROUND", async () => {
    const { world, arm } = await armageddonWorld();
    playMatch(arm, ["D"]);
    complete(world, 2);
    await gen(world);
    const block = await correction(world, 2, () => playMatch(arm, ["H"]));
    expect(block?.code).toBe("KO_RESULT_LATER_ROUND");
    expect(block?.params).toMatchObject({ roundNumber: 2, laterRound: 3 });
  });

  it("classical corrected while the Armageddon is still open: free; deleting the Armageddon (the latest round) and generating again advances t1", async () => {
    const { world, level } = await armageddonWorld();
    expect(await correction(world, 1, () => playMatch(level, ["H", "H"]))).toBeNull();
    world.rounds = world.rounds.filter((r) => r.roundNumber !== 2);
    expect((await gen(world)).status).toBe(201);
    const final = roundNo(world, 2);
    expect(final).toMatchObject({ koBracketType: "WINNER", koRoundIndex: 1, koTiebreakStage: null });
    expect(matches(final).flatMap((m) => [m.homeTeamId, m.awayTeamId]).sort()).toEqual(["t1", "t2"]);
  });
});

describe("the same correction in an individual KNOCKOUT (parity)", () => {
  async function individualArmageddon() {
    const world = newWorld("KNOCKOUT", { koBracketFormat: "SINGLE_ELIMINATION", koTiebreakPolicy: "ARMAGEDDON" }, { rounds: 0 });
    addPlayers(world, 4);
    await gen(world);
    const r1 = roundNo(world, 1);
    const g1 = r1.pairings.find((p) => p.whitePlayerId === "p1" || p.blackPlayerId === "p1")!;
    g1.result = "DRAW";
    for (const p of r1.pairings) if (p !== g1 && p.blackPlayerId) p.result = "WHITE_WIN";
    complete(world, 1);
    await gen(world);
    const arm = roundNo(world, 2);
    expect(arm.koTiebreakStage).toBe("ARMAGEDDON");
    arm.pairings[0].result = "DRAW";
    complete(world, 2);
    expect((await gen(world)).status).toBe(201);
    return { world, g1 };
  }

  it("classical draw corrected to a win for the Armageddon's White after the final → KO_RESULT_LATER_ROUND", async () => {
    const { world, g1 } = await individualArmageddon();
    const armWhite = roundNo(world, 2).pairings[0].whitePlayerId;
    // The final was played: before that the two would only change seats (ko-later-round.ts).
    roundNo(world, 3).pairings[0].result = "DRAW";
    const block = await correction(world, 1, () => {
      g1.result = g1.whitePlayerId === armWhite ? "WHITE_WIN" : "BLACK_WIN";
    });
    expect(block?.code).toBe("KO_RESULT_LATER_ROUND");
  });

  it("classical draw corrected to a win for the Armageddon's Black (who went through) → free", async () => {
    const { world, g1 } = await individualArmageddon();
    const armBlack = roundNo(world, 2).pairings[0].blackPlayerId;
    expect(
      await correction(world, 1, () => {
        g1.result = g1.whitePlayerId === armBlack ? "WHITE_WIN" : "BLACK_WIN";
      }),
    ).toBeNull();
  });
});

// ─── 2. Force-complete on a team tiebreak round ─────────

describe("forcing a team tiebreak round complete", () => {
  it("Armageddon round: its one open board is forced; the round completes", async () => {
    const { arm } = await armageddonWorld();
    const boards = arm.boardPairings.map((b) => ({ id: b.id, result: b.result as never, blackPlayerId: b.blackPlayerId }));
    expect(openTeamBoards(boards)).toEqual([arm.boardPairings[0].id]);
    const after = boards.map((b) => ({ ...b, result: "DOUBLE_FORFEIT" as never }));
    expect(teamRoundStatusAfterEntry("PAIRED", after)).toBe("COMPLETED");
  });

  it("rapid round (two matches × two boards): match 1 played 2–0, match 2 open → the two open boards of match 2 are forced (a team match is never decided early)", async () => {
    const world = newWorld("KNOCKOUT_TEAM", { koBracketFormat: "SINGLE_ELIMINATION", koTiebreakPolicy: "FIDE_FULL", boardCount: 2 }, { rounds: 0 });
    addTeams(world, 4, 2);
    await gen(world);
    for (const m of matches(roundNo(world, 1))) playMatch(m, m.homeTeamId === "t1" ? ["H", "A"] : ["H"]);
    complete(world, 1);
    await gen(world);
    const rapid = roundNo(world, 2);
    expect(rapid.koTiebreakStage).toBe("RAPID");
    const [m1, m2] = [...rapid.teamPairings].sort((a, b) => (a.koMatchNumber ?? 0) - (b.koMatchNumber ?? 0));
    playMatch(m1, ["H", "H"]);
    const boards = rapid.teamPairings.flatMap((tp) => tp.boardPairings).map((b) => ({ id: b.id, result: b.result as never, blackPlayerId: b.blackPlayerId }));
    expect(openTeamBoards(boards).sort()).toEqual(m2.boardPairings.map((b) => b.id).sort());
    expect(teamRoundStatusAfterEntry("IN_PROGRESS", boards)).toBeNull();
  });
});

// ─── 3. Deleting ─────────────────────────────────────────

describe("deleting a team tiebreak round", () => {
  it("KNOCKOUT_TEAM deletes like KNOCKOUT: one round, the latest (the tiebreak sub-round, or the third-place round before the final)", () => {
    expect(roundDeletionPolicy("KNOCKOUT_TEAM", null)).toEqual(roundDeletionPolicy("KNOCKOUT", null));
    expect(roundDeletionPolicy("KNOCKOUT_TEAM", null)).toMatchObject({ scope: "single", latestOnly: true });
  });
});

// ─── 4. Push ─────────────────────────────────────────────

describe("push: a team tiebreak round", () => {
  function view(stage: "ARMAGEDDON" | "BLITZ"): PushRoundView {
    const armageddon = stage === "ARMAGEDDON";
    return {
      roundId: "r2",
      roundNumber: 2,
      tournament: { id: "t1", name: "Pokal", publicSlug: "pokal", type: "KNOCKOUT_TEAM", koTotalRounds: 2 },
      round: { pairingSystem: "KNOCKOUT_TEAM", koBracketType: "WINNER", koRoundIndex: 0, koTiebreakStage: stage, wamPhase: null },
      stage: null,
      multiStage: false,
      pairings: [],
      teamMatches: armageddon
        ? [
            {
              matchNumber: 1,
              home: { id: "T1", name: "SK Nord" },
              away: { id: "T4", name: "SC Süd" },
              boards: [{ boardNumber: 1, whitePlayerId: "n1", blackPlayerId: "s1" }],
            },
          ]
        : [
            {
              matchNumber: 1,
              home: { id: "T1", name: "SK Nord" },
              away: { id: "T4", name: "SC Süd" },
              boards: [
                { boardNumber: 1, whitePlayerId: "n1", blackPlayerId: "s1" },
                { boardNumber: 2, whitePlayerId: "s2", blackPlayerId: "n2" },
              ],
            },
            {
              matchNumber: 2,
              home: { id: "T4", name: "SC Süd" },
              away: { id: "T1", name: "SK Nord" },
              boards: [
                { boardNumber: 1, whitePlayerId: "s1", blackPlayerId: "n1" },
                { boardNumber: 2, whitePlayerId: "n2", blackPlayerId: "s2" },
              ],
            },
          ],
    };
  }
  const follow = (sub: string, f: { player?: { id: string; name: string; teamId: string | null }; team?: { id: string; name: string } }) => ({
    subscriptionId: sub,
    locale: "de",
    player: f.player ?? null,
    team: f.team ?? null,
  });

  it.each(["ARMAGEDDON", "BLITZ"] as const)("%s: labelled as a bracket round (not 'Round 2')", (stage) => {
    expect(pushRoundLabel(view(stage)).kind).toBe("BRACKET");
  });

  it("Armageddon: the followed team gets its match; the board-1 player gets board 1 and White; a reserve not on the board gets the team match", () => {
    const msgs = composeRoundMessages(
      view("ARMAGEDDON"),
      [
        follow("a", { team: { id: "T4", name: "SC Süd" } }),
        follow("b", { player: { id: "n1", name: "N1", teamId: "T1" } }),
        follow("c", { player: { id: "n2", name: "N2", teamId: "T1" } }),
      ],
      "paired",
    );
    expect(msgs.map((m) => [m.subscriptionId, m.messageKey, m.params, m.colour ?? null])).toEqual([
      ["a", "paired.teamMatch", { home: "SK Nord", away: "SC Süd", match: 1 }, null],
      ["b", "paired.teamMatchBoard", { home: "SK Nord", away: "SC Süd", match: 1, board: 1 }, "white"],
      ["c", "paired.teamMatch", { home: "SK Nord", away: "SC Süd", match: 1 }, null],
    ]);
  });

  it("blitz (two matches): one message per follower, naming the first match (as the individual two-game tiebreak names the first game)", () => {
    const msgs = composeRoundMessages(view("BLITZ"), [follow("a", { team: { id: "T1", name: "SK Nord" } }), follow("b", { player: { id: "s2", name: "S2", teamId: "T4" } })], "paired");
    expect(msgs).toHaveLength(2);
    expect(msgs[0].params).toEqual({ home: "SK Nord", away: "SC Süd", match: 1 });
    expect(msgs[1]).toMatchObject({ messageKey: "paired.teamMatchBoard", params: { match: 1, board: 2 }, colour: "white" });
  });
});
