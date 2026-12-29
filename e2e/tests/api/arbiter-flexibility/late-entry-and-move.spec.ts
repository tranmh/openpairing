import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { generateTeams } from "../../../data/team-builder";
import { allWhiteWins } from "../../../data/result-generators";
import { runTournament } from "../../../helpers/tournament-runner";
import { uniqueId } from "../../../helpers/unique-id";
import type { PlayerData, RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { expectBlock, type RawResponse } from "../../../helpers/blocks";
import { expectMoved, missedRounds, movePlayers, putMissedRounds } from "../../../helpers/entrants";
import { createEvent } from "../../../helpers/events";

/**
 * Arbiter chaos matrix, items 3 and 8 (docs/plans/arbiter-flexibility.md,
 * Phase 4 + "Verification"): late entry with missed-round points → next
 * round → standings and TRF; and the player move before and after the start.
 *
 * Covered here:
 * - SWISS late entry with each point choice (zero / half / full-point bye in
 *   the completed rounds): the 201 body, the standings (`GET …/standings`),
 *   the TRF export (`GET …/export/trf`: `Z` / `H` / `+` in the entrant's round
 *   columns), the next round (every entrant paired, against the score group
 *   its points put it in), editing / removing missed rounds later (`PUT
 *   …/players/[playerId]/missed-rounds`) and the refusals (400
 *   MISSED_ROUNDS_INVALID: a round not completed, a round twice, a round with
 *   a game).
 * - FIDE mode: only zero or the requested-bye value; anything else is the
 *   explained 409 LATE_ENTRY_FIDE_BYE (ack FIDE_MODE_LOCKED), and accepting it
 *   — `acknowledge` or `breakGlass` — revokes FIDE mode.
 * - SWISS_TEAM late team: a full bye is the team bye row (scored
 *   `matchPointsForBye` and `pointsForBye × boards` in the team standings), a
 *   zero-point missed round is no row, a half-point bye is refused; editing it
 *   later; the late team is paired in the next round.
 * - Player move between two tournaments of one event: before either started,
 *   after the source started, after the target started, after both, back
 *   again (the target's withdrawn row is reactivated — no third row — with
 *   the missed rounds the dialog sends, kept games untouched; also when only
 *   the target started: the source row is deleted), and MOVE_OPEN_GAME while
 *   the source's round is PAIRED.
 * - Reinstating a player a move made active elsewhere: activate all skips
 *   and reports them, the single reinstate answers PLAYER_ACTIVE_ELSEWHERE.
 *
 * Exclusions, with the reason:
 * - Late entry with missed-round points is Swiss-only by design: a round
 *   robin, WAM or bracket answers LATE_ENTRY_NOT_PAIRED and refuses missed
 *   rounds (pinned per type in player-lifecycle-matrix.spec.ts), so there
 *   are no points, standings or TRF columns of a late entrant to assert there.
 * - The move is type-agnostic (`planPlayerMove` decides on "started" only;
 *   src/lib/player-move.ts); it is run on SWISS ↔ SWISS, the one pair where
 *   the target's late entrant also takes missed-round byes. A move into a
 *   non-Swiss target answers the same not-paired notice as a direct add.
 * - `matchPointsForBye` (default 0) is set at create in the late-team test
 *   (part of the create / update API since altbach-day FINDING-16) so the
 *   bye's match points are visible in the standings.
 */

function expectInvalid(res: RawResponse) {
  expect(res.status, JSON.stringify(res.body)).toBe(400);
  expect((res.body as { code: string }).code).toBe("MISSED_ROUNDS_INVALID");
  expect((res.body as { error: string }).error.length).toBeGreaterThan(0);
}

function addPlayerRaw(driver: TournamentDriver, tid: string, name: string, extra: Record<string, unknown> = {}) {
  return driver.rawRequest("POST", `/api/tournaments/${tid}/players`, {
    name,
    ratingNational: 1000,
    ratingInternational: 1000,
    ...extra,
  });
}

type Added = PlayerData & {
  missedRounds?: { roundNumber: number; before: string | null; after: string | null }[];
  notice?: { code: string } | null;
};

async function addPlayer(driver: TournamentDriver, tid: string, name: string, extra: Record<string, unknown> = {}) {
  const res = await addPlayerRaw(driver, tid, name, extra);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Added;
}

async function scoreOf(driver: TournamentDriver, tid: string): Promise<Map<string, number>> {
  return new Map((await driver.getStandings(tid)).map((r) => [r.playerId!, r.score]));
}

/** The round columns of a player's TRF `001` line: `[opponent, colour, result]` per round. */
function trfRounds(trf: string, name: string): [string, string, string][] {
  const line = trf.split("\n").find((l) => l.startsWith("001 ") && l.includes(name));
  expect(line, `TRF line of ${name}`).toBeDefined();
  const cols = line!.slice(91);
  const out: [string, string, string][] = [];
  for (let i = 0; i < cols.length; i += 10) {
    const chunk = cols.slice(i, i + 10);
    if (chunk.trim() === "") continue;
    const [opp, colour, result] = chunk.trim().split(/\s+/);
    out.push([opp, colour, result]);
  }
  return out;
}

function pairingOf(round: RoundData, pid: string) {
  return (round.pairings ?? []).find((p) => p.whitePlayerId === pid || p.blackPlayerId === pid);
}

function opponentOf(round: RoundData, pid: string): string | null {
  const p = pairingOf(round, pid);
  if (!p) return null;
  return p.whitePlayerId === pid ? p.blackPlayerId : p.whitePlayerId;
}

// ═══════════════════════════════════════════════════════════════════════════

test.describe("Late entry with missed-round points (SWISS)", () => {
  test("zero / half / full-point byes → standings, TRF codes, edit later, next round in the right score group", async ({
    driver,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).build());
    const tid = t.id;
    await driver.addPlayersBulk(tid, generatePlayers(6));
    await runTournament(driver, tid, 2, allWhiteWins);
    const originals = (await driver.getPlayers(tid)).map((p) => p.id);

    // What the add form reads: Swiss byes, both completed rounds, all three results.
    const info = await driver.rawRequest("GET", `/api/tournaments/${tid}/late-entry`);
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({
      kind: "byes",
      completedRounds: [1, 2],
      openRound: null,
      allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
      defaultResult: "ZERO_POINT_BYE",
      notice: null,
    });

    // Refusals first: nothing is added.
    expectInvalid(await addPlayerRaw(driver, tid, "Bad Round", { missedRounds: missedRounds("BYE", 3) }));
    expectInvalid(
      await addPlayerRaw(driver, tid, "Bad Twice", {
        missedRounds: [...missedRounds("BYE", 1), ...missedRounds("ZERO_POINT_BYE", 1)],
      }),
    );
    expect(await driver.getPlayers(tid)).toHaveLength(6);

    const zero = await addPlayer(driver, tid, "Late Zero", { missedRounds: missedRounds("ZERO_POINT_BYE", 1, 2) });
    const half = await addPlayer(driver, tid, "Late Half", { missedRounds: missedRounds("HALF_POINT_BYE", 1, 2) });
    const full = await addPlayer(driver, tid, "Late Full", { missedRounds: missedRounds("BYE", 1, 2) });
    for (const [p, result] of [
      [zero, "ZERO_POINT_BYE"],
      [half, "HALF_POINT_BYE"],
      [full, "BYE"],
    ] as const) {
      expect(p.notice ?? null).toBeNull(); // no round is open
      expect(p.missedRounds).toEqual([
        { roundNumber: 1, before: null, after: result },
        { roundNumber: 2, before: null, after: result },
      ]);
    }
    // Stored as bye rows in the completed rounds (they stay COMPLETED).
    for (const n of [1, 2]) {
      const round = await driver.getRound(tid, n);
      expect(round.status).toBe("COMPLETED");
      expect(pairingOf(round, full.id)).toMatchObject({ blackPlayerId: null, result: "BYE" });
      expect(pairingOf(round, half.id)).toMatchObject({ blackPlayerId: null, result: "HALF_POINT_BYE" });
      expect(pairingOf(round, zero.id)).toMatchObject({ blackPlayerId: null, result: "ZERO_POINT_BYE" });
    }

    // Standings: 0, 1, 2 points.
    let scores = await scoreOf(driver, tid);
    expect(scores.get(zero.id)).toBe(0);
    expect(scores.get(half.id)).toBe(1);
    expect(scores.get(full.id)).toBe(2);

    // TRF: the bye codes in the entrant's round columns.
    let trf = await driver.exportTrf(tid);
    expect(trfRounds(trf, "Late Zero").map((r) => r[2])).toEqual(["Z", "Z"]);
    expect(trfRounds(trf, "Late Half").map((r) => r[2])).toEqual(["H", "H"]);
    // A late entrant's credited missed round is a full-point bye, `F`, not the
    // pairing-allocated `U` (TRF16 col. 99; docs/plans/arbiter-case-decisions.md).
    expect(trfRounds(trf, "Late Full").map((r) => r[2])).toEqual(["F", "F"]);
    for (const r of trfRounds(trf, "Late Full")) expect(r[0]).toBe("0000");

    // ── Edit later: the editor's view, a change, a removal ──
    const view = await driver.rawRequest("GET", `/api/tournaments/${tid}/players/${zero.id}/missed-rounds`);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({
      kind: "byes",
      editable: true,
      rounds: [
        { roundNumber: 1, result: "ZERO_POINT_BYE", hasGame: false },
        { roundNumber: 2, result: "ZERO_POINT_BYE", hasGame: false },
      ],
    });
    const changed = await putMissedRounds(driver, tid, zero.id, { missedRounds: [{ roundNumber: 1, result: "HALF_POINT_BYE" }] });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body).toEqual({
      missedRounds: [{ roundNumber: 1, before: "ZERO_POINT_BYE", after: "HALF_POINT_BYE" }],
    });
    const removed = await putMissedRounds(driver, tid, full.id, { missedRounds: [{ roundNumber: 2, result: null }] });
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(removed.body).toEqual({ missedRounds: [{ roundNumber: 2, before: "BYE", after: null }] });
    expect(pairingOf(await driver.getRound(tid, 2), full.id)).toBeUndefined();
    scores = await scoreOf(driver, tid);
    expect(scores.get(zero.id)).toBe(0.5);
    expect(scores.get(full.id)).toBe(1);
    trf = await driver.exportTrf(tid);
    expect(trfRounds(trf, "Late Zero")[0][2]).toBe("H");
    expect(trfRounds(trf, "Late Full")[0][2]).toBe("F");
    // A round without a row is written as not paired (zero points).
    expect(trfRounds(trf, "Late Full")[1]).toEqual(["0000", "-", "Z"]);

    // Refused edits: a round with a game, a round not completed.
    expectInvalid(await putMissedRounds(driver, tid, originals[0], { missedRounds: [{ roundNumber: 1, result: "BYE" }] }));
    expectInvalid(await putMissedRounds(driver, tid, zero.id, { missedRounds: [{ roundNumber: 3, result: "BYE" }] }));

    // Back to the full point; zero back to zero.
    expect((await putMissedRounds(driver, tid, full.id, { missedRounds: [{ roundNumber: 2, result: "BYE" }] })).status).toBe(200);
    expect((await putMissedRounds(driver, tid, zero.id, { missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] })).status).toBe(200);
    scores = await scoreOf(driver, tid);
    expect([scores.get(zero.id), scores.get(half.id), scores.get(full.id)]).toEqual([0, 1, 2]);

    // ── Next round: every entrant is paired, in the score group of its points ──
    const before = await scoreOf(driver, tid);
    const r3 = await driver.generateRound(tid);
    expect(r3.roundNumber).toBe(3);
    for (const p of [zero, half, full]) {
      const row = pairingOf(r3, p.id);
      expect(row, `${p.name} paired in round 3`).toBeDefined();
      const opp = opponentOf(r3, p.id);
      if (opp === null) continue; // the pairing-allocated bye
      // A Swiss pairing never puts the entrant further than one point from its group.
      expect(Math.abs(before.get(opp)! - before.get(p.id)!), `${p.name} vs ${opp}`).toBeLessThanOrEqual(1);
    }
    // After two all-white-wins rounds of six the originals stand 2 / 1 / 1 / 1 / 1 / 0:
    // the full-point entrant forms the 2-point group with the leader and meets
    // them; the pairing-allocated bye (nine players) goes to the 0-point group
    // the zero-point entrant joined.
    const dist = [...before.values()].sort((x, y) => y - x);
    expect(dist).toEqual([2, 2, 1, 1, 1, 1, 1, 0, 0]);
    const fullOpp = opponentOf(r3, full.id);
    expect(fullOpp).not.toBeNull();
    expect(before.get(fullOpp!)).toBe(2);
    const pab = (r3.pairings ?? []).find((p) => p.blackPlayerId === null)!;
    expect(before.get(pab.whitePlayerId)).toBe(0);
    const zeroOpp = opponentOf(r3, zero.id);
    if (zeroOpp) expect(before.get(zeroOpp)!).toBeLessThanOrEqual(1);

    // Results of round 3 → standings add up: missed-round points + the round-3 result.
    await driver.submitResults(tid, 3, allWhiteWins(r3.pairings ?? []));
    const after = await scoreOf(driver, tid);
    const final = await driver.getRound(tid, 3);
    for (const p of [zero, half, full]) {
      const row = pairingOf(final, p.id)!;
      const gained =
        row.blackPlayerId === null
          ? row.result === "BYE"
            ? 1
            : row.result === "HALF_POINT_BYE"
              ? 0.5
              : 0
          : row.whitePlayerId === p.id
            ? 1
            : 0;
      expect(after.get(p.id)).toBe(before.get(p.id)! + gained);
    }
    // TRF after round 3: the bye columns kept, a third column played.
    trf = await driver.exportTrf(tid);
    const fullCols = trfRounds(trf, "Late Full");
    expect(fullCols.map((r) => r[2]).slice(0, 2)).toEqual(["F", "F"]);
    expect(fullCols).toHaveLength(3);
  });
});

test.describe("Late entry in FIDE mode (SWISS)", () => {
  for (const how of ["acknowledge", "breakGlass"] as const) {
    test(`only zero or the requested-bye value; a full point is LATE_ENTRY_FIDE_BYE, accepted via ${how} it revokes FIDE mode`, async ({
      driver,
    }) => {
      // FIDE mode is switched on before round 1 (it cannot be activated later).
      const t = await driver.createTournament({ ...new TournamentBuilder().swiss().withRounds(4).build(), fideMode: "ACTIVE" });
      const tid = t.id;
      await driver.addPlayersBulk(tid, generatePlayers(6));
      await runTournament(driver, tid, 1, allWhiteWins);
      expect((await driver.getTournament(tid)).fideMode).toBe("ACTIVE");

      const info = await driver.rawRequest("GET", `/api/tournaments/${tid}/late-entry`);
      // pointsForRequestedBye 0.5 (builder default): zero or half.
      expect(info.body).toMatchObject({ fideMode: "ACTIVE", allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE"] });

      const zero = await addPlayer(driver, tid, "Fide Zero", { missedRounds: missedRounds("ZERO_POINT_BYE", 1) });
      const half = await addPlayer(driver, tid, "Fide Half", { missedRounds: missedRounds("HALF_POINT_BYE", 1) });
      expect(zero.missedRounds).toHaveLength(1);
      expect(half.missedRounds).toHaveLength(1);

      const refused = await addPlayerRaw(driver, tid, "Fide Full", { missedRounds: missedRounds("BYE", 1) });
      const block = expectBlock(refused, "LATE_ENTRY_FIDE_BYE", true);
      expect(block.ack).toBe("FIDE_MODE_LOCKED");
      expect((refused.body as { code: string }).code).toBe("FIDE_MODE_LOCKED");
      // The edit route answers the same block.
      expectBlock(await putMissedRounds(driver, tid, half.id, { missedRounds: [{ roundNumber: 1, result: "BYE" }] }), "LATE_ENTRY_FIDE_BYE", true);
      expect(await driver.getPlayers(tid)).toHaveLength(8);
      expect((await driver.getTournament(tid)).fideMode).toBe("ACTIVE");

      const accept = how === "acknowledge" ? { acknowledge: ["FIDE_MODE_LOCKED"] } : { breakGlass: true };
      const full = await addPlayer(driver, tid, "Fide Full", { missedRounds: missedRounds("BYE", 1), ...accept });
      expect(full.missedRounds).toEqual([{ roundNumber: 1, before: null, after: "BYE" }]);
      expect((await driver.getTournament(tid)).fideMode).toBe("REVOKED");
      expect((await scoreOf(driver, tid)).get(full.id)).toBe(1);

      // Revoked: a full point needs no acceptance any more.
      expect((await putMissedRounds(driver, tid, half.id, { missedRounds: [{ roundNumber: 1, result: "BYE" }] })).status).toBe(200);
    });
  }
});

test.describe("Late team in a Swiss team tournament", () => {
  test("a full bye is the team bye (matchPointsForBye, pointsForBye × boards), zero is no row, half is refused; the late team is paired next", async ({
    driver,
  }) => {
    const BOARDS = 2;
    // Two match points for a team bye: under 1-½-0 with two boards, a won match.
    const { id: tid } = await driver.createTournament({
      ...new TournamentBuilder().swissTeam(BOARDS).withRounds(4).build(),
      matchPointsForBye: 2,
    });
    expect((await driver.getTournament(tid)).matchPointsForBye).toBe(2);

    await driver.addPlayersBulk(tid, generatePlayers(4 * BOARDS));
    const players = (await driver.getPlayers(tid)).sort((a, b) => a.startingRank - b.startingRank);
    for (const s of generateTeams(4, BOARDS, players)) {
      const team = await driver.createTeam(tid, { name: s.name, shortName: s.shortName });
      await driver.assignMembers(tid, team.id, s.memberAssignments);
    }
    const r1 = await driver.generateRound(tid);
    const teamOf = new Map((await driver.getTeams(tid)).flatMap((tm) => tm.members.map((m) => [m.playerId, tm.id] as const)));
    const boards = (r1.teamPairings ?? []).flatMap((tp) =>
      tp.boardPairings
        .filter((bp) => bp.blackPlayerId)
        .map((bp) => ({
          boardPairingId: bp.id,
          result: teamOf.get(bp.whitePlayerId) === tp.homeTeam.id ? "WHITE_WIN" : "BLACK_WIN",
        })),
    );
    await driver.submitBoardResults(tid, 1, boards);

    const info = await driver.rawRequest("GET", `/api/tournaments/${tid}/late-entry?entity=team`);
    expect(info.body).toMatchObject({ kind: "team-byes", completedRounds: [1], allowedResults: ["ZERO_POINT_BYE", "BYE"] });

    const halfRes = await driver.rawRequest("POST", `/api/tournaments/${tid}/teams`, {
      name: "Late Half",
      missedRounds: missedRounds("HALF_POINT_BYE", 1),
    });
    expectInvalid(halfRes);

    const byeRes = await driver.rawRequest("POST", `/api/tournaments/${tid}/teams`, {
      name: "Late Bye",
      shortName: "LB",
      missedRounds: missedRounds("BYE", 1),
    });
    expect(byeRes.status, JSON.stringify(byeRes.body)).toBe(201);
    const bye = byeRes.body as { id: string; missedRounds: unknown[]; notice: unknown };
    expect(bye.missedRounds).toEqual([{ roundNumber: 1, before: null, after: "BYE" }]);
    expect(bye.notice).toBeNull();
    const zeroRes = await driver.rawRequest("POST", `/api/tournaments/${tid}/teams`, {
      name: "Late Zero",
      shortName: "LZ",
      missedRounds: missedRounds("ZERO_POINT_BYE", 1),
    });
    expect(zeroRes.status, JSON.stringify(zeroRes.body)).toBe(201);
    const zero = zeroRes.body as { id: string; missedRounds: unknown[] };
    expect(zero.missedRounds).toEqual([]); // a zero-point missed round is no row

    const round1 = await driver.getRound(tid, 1);
    expect((round1.teamPairings ?? []).find((tp) => tp.homeTeam.id === bye.id)).toMatchObject({ awayTeam: null });
    expect((round1.teamPairings ?? []).some((tp) => tp.homeTeam.id === zero.id || tp.awayTeam?.id === zero.id)).toBe(false);

    type TeamRow = { playerId?: string; teamId?: string; matchPoints: number; gamePoints: number };
    const teamRows = async () =>
      new Map(((await driver.getStandings(tid)) as unknown as TeamRow[]).map((r) => [r.teamId ?? r.playerId!, r]));
    let rows = await teamRows();
    expect(rows.get(bye.id)).toMatchObject({ matchPoints: 2, gamePoints: 1 * BOARDS });
    expect(rows.get(zero.id)).toMatchObject({ matchPoints: 0, gamePoints: 0 });

    // Rosters for both late teams (a player joining a roster needs no missed rounds).
    for (const [teamId, label] of [
      [bye.id, "LB"],
      [zero.id, "LZ"],
    ] as const) {
      const members = [];
      for (let b = 1; b <= BOARDS; b++) {
        const p = await addPlayer(driver, tid, `${label} Member ${b}`);
        expect(p.notice ?? null).toBeNull();
        members.push({ playerId: p.id, boardNumber: b });
      }
      await driver.assignMembers(tid, teamId, members);
    }

    // Edit later: the zero team gets the bye after all, the bye team loses it, then gets it back.
    const view = await driver.rawRequest("GET", `/api/tournaments/${tid}/teams/${zero.id}/missed-rounds`);
    expect(view.body).toMatchObject({ kind: "team-byes", editable: true, rounds: [{ roundNumber: 1, result: null, hasGame: false }] });
    const put = (teamId: string, result: string | null) =>
      driver.rawRequest("PUT", `/api/tournaments/${tid}/teams/${teamId}/missed-rounds`, {
        missedRounds: [{ roundNumber: 1, result }],
      });
    const gave = await put(zero.id, "BYE");
    expect(gave.status, JSON.stringify(gave.body)).toBe(200);
    expect(gave.body).toEqual({ missedRounds: [{ roundNumber: 1, before: null, after: "BYE" }] });
    // With a roster now, the team bye carries board bye rows for its members.
    const zeroBye = (await driver.getRound(tid, 1)).teamPairings!.find((tp) => tp.homeTeam.id === zero.id)!;
    expect(zeroBye.awayTeam).toBeNull();
    expect(zeroBye.boardPairings).toHaveLength(BOARDS);
    const took = await put(bye.id, "ZERO_POINT_BYE");
    expect(took.body).toEqual({ missedRounds: [{ roundNumber: 1, before: "BYE", after: null }] });
    rows = await teamRows();
    expect(rows.get(bye.id)).toMatchObject({ matchPoints: 0, gamePoints: 0 });
    expect(rows.get(zero.id)).toMatchObject({ matchPoints: 2, gamePoints: BOARDS });
    expect((await put(bye.id, "BYE")).status).toBe(200);
    // A round with a match is refused.
    const played = (r1.teamPairings ?? []).find((tp) => tp.awayTeam)!.homeTeam.id;
    expectInvalid(await put(played, "BYE"));

    // Round 2: six teams, the two late ones paired (each against a team, not a bye).
    const r2 = await driver.generateRound(tid);
    for (const id of [bye.id, zero.id]) {
      const match = (r2.teamPairings ?? []).find((tp) => tp.homeTeam.id === id || tp.awayTeam?.id === id);
      expect(match, `late team ${id} paired in round 2`).toBeDefined();
      expect(match!.awayTeam).not.toBeNull();
    }
  });
});

// ─── Player move ─────────────────────────────────────────────────────────

/** Rows of one person (by name) across both tournaments. */
async function rowsNamed(driver: TournamentDriver, tids: string[], name: string) {
  const out: { tid: string; id: string; active: boolean }[] = [];
  for (const tid of tids) {
    for (const p of await driver.getPlayers(tid)) {
      if (p.name === name) out.push({ tid, id: p.id, active: p.active !== false });
    }
  }
  return out;
}

async function playRound(driver: TournamentDriver, tid: string, query = "") {
  const res = await driver.rawRequest("POST", `/api/tournaments/${tid}/rounds${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const round = res.body as RoundData;
  await driver.submitResults(tid, round.roundNumber, allWhiteWins(round.pairings ?? []));
  return driver.getRound(tid, round.roundNumber);
}

test.describe("Player move within an event — before and after the start", () => {
  test("before start → source started → target started → both started → back again; MOVE_OPEN_GAME while the source round is PAIRED", async ({
    driver,
  }) => {
    const eventId = (await createEvent(driver, { name: `Move Matrix ${uniqueId()}` })).id;
    const build = () => ({ ...new TournamentBuilder().swiss().withRounds(4).build(), eventId });
    const a = (await driver.createTournament(build())).id;
    const b = (await driver.createTournament(build())).id;
    const both = [a, b];
    await driver.addPlayersBulk(a, generatePlayers(6).map((p, i) => ({ ...p, name: `A Player ${i + 1}` })));
    await driver.addPlayersBulk(b, generatePlayers(6).map((p, i) => ({ ...p, name: `B Player ${i + 1}` })));
    const aPlayers = () => driver.getPlayers(a);
    const byName = async (tid: string, name: string) => (await driver.getPlayers(tid)).find((p) => p.name === name)!;

    // ── Neither started: the row is re-pointed (same id), 200 without asking ──
    const p1 = await byName(a, "A Player 6");
    const m0 = expectMoved(await movePlayers(driver, a, b, [p1.id]));
    expect(m0).toMatchObject({ count: 1, phase: "before-start", moves: [{ sourcePlayerId: p1.id, targetPlayerId: p1.id, mode: "repointed" }] });
    expect(await rowsNamed(driver, both, "A Player 6")).toEqual([{ tid: b, id: p1.id, active: true }]);
    expect(await aPlayers()).toHaveLength(5);
    expect(await driver.getPlayers(b)).toHaveLength(7);

    // ── Only the source started: MOVE_SOURCE_STARTED; accepted → A keeps a withdrawn row with its games, B a new row ──
    const aR1 = await playRound(driver, a);
    const p2 = await byName(a, "A Player 1");
    const p2Game = pairingOf(aR1, p2.id)!;
    expect(p2Game.blackPlayerId).not.toBeNull();
    const asked = await movePlayers(driver, a, b, [p2.id]);
    expectBlock(asked, "MOVE_SOURCE_STARTED", true);
    expect(await rowsNamed(driver, both, "A Player 1")).toEqual([{ tid: a, id: p2.id, active: true }]);
    // Missed rounds into a target that has not started: refused.
    expectInvalid(await movePlayers(driver, a, b, [p2.id], { acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: missedRounds("BYE", 1) }));
    const m1 = expectMoved(await movePlayers(driver, a, b, [p2.id], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
    expect(m1.phase).toBe("source-started");
    expect(m1.moves).toHaveLength(1);
    expect(m1.moves[0]).toMatchObject({ sourcePlayerId: p2.id, mode: "copied" });
    const p2InB = m1.moves[0].targetPlayerId;
    expect(p2InB).not.toBe(p2.id);
    expect(await rowsNamed(driver, both, "A Player 1")).toEqual([
      { tid: a, id: p2.id, active: false },
      { tid: b, id: p2InB, active: true },
    ]);
    // The source's game is kept.
    expect(pairingOf(await driver.getRound(a, 1), p2.id)).toMatchObject({ id: p2Game.id, result: p2Game.result });

    // ── Only the target started: B → A is MOVE_DEST_STARTED; accepted → re-pointed as a late entrant with its missed round ──
    const p3 = await byName(b, "B Player 2");
    expectBlock(await movePlayers(driver, b, a, [p3.id]), "MOVE_DEST_STARTED", true);
    const m2 = expectMoved(
      await movePlayers(driver, b, a, [p3.id], { acknowledge: ["MOVE_DEST_STARTED"], missedRounds: missedRounds("HALF_POINT_BYE", 1) }),
    );
    expect(m2).toMatchObject({ phase: "target-started", moves: [{ sourcePlayerId: p3.id, targetPlayerId: p3.id, mode: "repointed" }] });
    expect(await rowsNamed(driver, both, "B Player 2")).toEqual([{ tid: a, id: p3.id, active: true }]);
    expect(pairingOf(await driver.getRound(a, 1), p3.id)).toMatchObject({ blackPlayerId: null, result: "HALF_POINT_BYE" });
    expect((await scoreOf(driver, a)).get(p3.id)).toBe(0.5);

    // ── Both started: A → B, MOVE_SOURCE_STARTED; the late entrant takes B's missed round ──
    const bR1 = await playRound(driver, b, "?force=1");
    expect(pairingOf(bR1, p2InB)).toBeDefined(); // the copy plays B's round 1
    const p4 = await byName(a, "A Player 2");
    const asked2 = await movePlayers(driver, a, b, [p4.id], { missedRounds: missedRounds("ZERO_POINT_BYE", 1) });
    expectBlock(asked2, "MOVE_SOURCE_STARTED", true);
    const m3 = expectMoved(
      await movePlayers(driver, a, b, [p4.id], { acknowledge: ["MOVE_SOURCE_STARTED"], missedRounds: missedRounds("ZERO_POINT_BYE", 1) }),
    );
    expect(m3.phase).toBe("both-started");
    expect(m3.moves[0].mode).toBe("copied");
    const p4InB = m3.moves[0].targetPlayerId;
    expect(await rowsNamed(driver, both, "A Player 2")).toEqual([
      { tid: a, id: p4.id, active: false },
      { tid: b, id: p4InB, active: true },
    ]);
    expect(pairingOf(await driver.getRound(b, 1), p4InB)).toMatchObject({ blackPlayerId: null, result: "ZERO_POINT_BYE" });
    expect(pairingOf(await driver.getRound(a, 1), p4.id)?.blackPlayerId).not.toBeNull(); // A's game kept

    // ── Back again: B → A reactivates A's withdrawn row — no third row; B's row withdrawn with its game ──
    // Sent as the move dialog sends it: A started, so every completed round of
    // A goes along as a missed round — the reactivated row played round 1, so
    // it keeps that game (a missed round lands only where the row has nothing).
    const backGame = pairingOf(await driver.getRound(b, 1), p2InB)!;
    const backBody = { missedRounds: missedRounds("ZERO_POINT_BYE", 1) };
    const askedBack = await movePlayers(driver, b, a, [p2InB], backBody);
    expectBlock(askedBack, "MOVE_SOURCE_STARTED", true);
    expect((askedBack.body as { reactivations: unknown[] }).reactivations).toEqual([
      { sourcePlayerId: p2InB, targetPlayerId: p2.id, name: "A Player 1" },
    ]);
    const m4 = expectMoved(await movePlayers(driver, b, a, [p2InB], { ...backBody, acknowledge: ["MOVE_SOURCE_STARTED"] }));
    expect(m4).toMatchObject({ phase: "both-started", moves: [{ sourcePlayerId: p2InB, targetPlayerId: p2.id, mode: "reactivated" }] });
    expect(await rowsNamed(driver, both, "A Player 1")).toEqual([
      { tid: a, id: p2.id, active: true },
      { tid: b, id: p2InB, active: false },
    ]);
    expect(pairingOf(await driver.getRound(b, 1), p2InB)).toMatchObject({ id: backGame.id, result: backGame.result });
    expect(pairingOf(await driver.getRound(a, 1), p2.id)).toMatchObject({ id: p2Game.id });
    // No bye row next to the game.
    expect((await driver.getRound(a, 1)).pairings!.filter((p) => p.whitePlayerId === p2.id || p.blackPlayerId === p2.id)).toHaveLength(1);
    // Row counts: A = 6 − A Player 6 (re-pointed out) + B Player 2 (re-pointed in);
    // B = 6 − B Player 2 + A Player 6 + the copies of A Player 1 and A Player 2.
    expect(await aPlayers()).toHaveLength(6);
    expect(await driver.getPlayers(b)).toHaveLength(8);

    // The next round of A pairs the reactivated player and not the moved-out ones.
    const aR2 = await driver.rawRequest("POST", `/api/tournaments/${a}/rounds`);
    expect(aR2.status, JSON.stringify(aR2.body)).toBe(201);
    const r2 = aR2.body as RoundData;
    expect(pairingOf(r2, p2.id)).toBeDefined();
    expect(pairingOf(r2, p3.id)).toBeDefined();
    expect(pairingOf(r2, p4.id)).toBeUndefined();

    // ── MOVE_OPEN_GAME: A's round 2 is PAIRED and the player's game has no result ──
    const open = r2.pairings!.find((p) => p.blackPlayerId && p.whitePlayerId !== p2.id && p.blackPlayerId !== p2.id)!;
    const mover = open.whitePlayerId;
    const refused = await movePlayers(driver, a, b, [mover], { acknowledge: ["MOVE_SOURCE_STARTED"] });
    const block = expectBlock(refused, "MOVE_OPEN_GAME", false);
    expect(block.workarounds.map((w) => w.id)).toContain("openPairings");
    // Nothing changed.
    expect((await aPlayers()).find((p) => p.id === mover)?.active).not.toBe(false);
    expect(await driver.getPlayers(b)).toHaveLength(8);
    // With its result entered, the move goes through.
    await driver.submitResults(a, 2, [{ pairingId: open.id, result: "WHITE_WIN" }]);
    const m5 = expectMoved(await movePlayers(driver, a, b, [mover], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
    expect(m5.moves[0].mode).toBe("copied");
    expect(await driver.getPlayers(b)).toHaveLength(9);
  });

  test("reinstating a player a move made active elsewhere: activate all skips and reports them, the single reinstate asks PLAYER_ACTIVE_ELSEWHERE", async ({
    driver,
  }) => {
    const eventId = (await createEvent(driver, { name: `Move Matrix ${uniqueId()}` })).id;
    const build = () => ({ ...new TournamentBuilder().swiss().withRounds(4).build(), eventId });
    const a = (await driver.createTournament(build())).id;
    const b = (await driver.createTournament(build())).id;
    await driver.addPlayersBulk(a, generatePlayers(6).map((p, i) => ({ ...p, name: `XA Player ${i + 1}` })));
    await driver.addPlayersBulk(b, generatePlayers(4).map((p, i) => ({ ...p, name: `XB Player ${i + 1}` })));
    await playRound(driver, a);
    const players = await driver.getPlayers(a);
    const mover = players.find((x) => x.name === "XA Player 1")!;
    const plain = players.find((x) => x.name === "XA Player 2")!;
    const bName = (await driver.getTournament(b)).name;

    expectMoved(await movePlayers(driver, a, b, [mover.id], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
    // An ordinary withdrawal for contrast.
    const w = await driver.rawRequest("PATCH", `/api/tournaments/${a}/players/${plain.id}`, { active: false });
    expect(w.status, JSON.stringify(w.body)).toBe(200);

    // Activate all: the ordinary one comes back, the moved one is skipped and named.
    const all = await driver.rawRequest("PATCH", `/api/tournaments/${a}/players/bulk-active`, { active: true });
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    expect((all.body as { skipped: unknown[] }).skipped).toEqual([
      { id: mover.id, name: "XA Player 1", tournamentId: b, tournamentName: bName },
    ]);
    let rows = new Map((await driver.getPlayers(a)).map((x) => [x.id, x.active !== false]));
    expect(rows.get(plain.id)).toBe(true);
    expect(rows.get(mover.id)).toBe(false);

    // The single reinstate: explained, the way out is moving them back from B.
    const asked = await driver.rawRequest("PATCH", `/api/tournaments/${a}/players/${mover.id}`, { active: true });
    const block = expectBlock(asked, "PLAYER_ACTIVE_ELSEWHERE", true);
    expect(block.ack).toBe("PLAYER_ACTIVE_ELSEWHERE");
    expect(block.workarounds).toEqual([expect.objectContaining({ id: "moveBackInstead", href: `/tournaments/${b}/players` })]);
    rows = new Map((await driver.getPlayers(a)).map((x) => [x.id, x.active !== false]));
    expect(rows.get(mover.id)).toBe(false);

    // Accepted: reinstated here (and still active in B — the arbiter chose it).
    const accepted = await driver.rawRequest("PATCH", `/api/tournaments/${a}/players/${mover.id}`, {
      active: true,
      acknowledge: ["PLAYER_ACTIVE_ELSEWHERE"],
    });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(await rowsNamed(driver, [a, b], "XA Player 1")).toEqual([
      { tid: a, id: mover.id, active: true },
      { tid: b, id: expect.any(String), active: true },
    ]);
  });

  test("back again while only the target started (re-point): the withdrawn row comes back, the copy goes — one row of the person", async ({
    driver,
  }) => {
    const eventId = (await createEvent(driver, { name: `Move Matrix ${uniqueId()}` })).id;
    const build = () => ({ ...new TournamentBuilder().swiss().withRounds(4).build(), eventId });
    const a = (await driver.createTournament(build())).id;
    const b = (await driver.createTournament(build())).id;
    await driver.addPlayersBulk(a, generatePlayers(6).map((p, i) => ({ ...p, name: `RA Player ${i + 1}` })));
    await driver.addPlayersBulk(b, generatePlayers(4).map((p, i) => ({ ...p, name: `RB Player ${i + 1}` })));
    const aR1 = await playRound(driver, a);
    const p = (await driver.getPlayers(a)).find((x) => x.name === "RA Player 1")!;
    const game = pairingOf(aR1, p.id)!;

    // A started, B not: A keeps a withdrawn row, B gets a copy.
    const out = expectMoved(await movePlayers(driver, a, b, [p.id], { acknowledge: ["MOVE_SOURCE_STARTED"] }));
    const copy = out.moves[0].targetPlayerId;

    // Back from B (not started) into A (started): MOVE_DEST_STARTED names the return.
    const backBody = { missedRounds: missedRounds("ZERO_POINT_BYE", 1) };
    const asked = await movePlayers(driver, b, a, [copy], backBody);
    expectBlock(asked, "MOVE_DEST_STARTED", true);
    expect((asked.body as { reactivations: unknown[] }).reactivations).toEqual([
      { sourcePlayerId: copy, targetPlayerId: p.id, name: "RA Player 1" },
    ]);
    const back = expectMoved(await movePlayers(driver, b, a, [copy], { ...backBody, acknowledge: ["MOVE_DEST_STARTED"] }));
    expect(back).toMatchObject({ phase: "target-started", moves: [{ sourcePlayerId: copy, targetPlayerId: p.id, mode: "reactivated" }] });
    expect(await rowsNamed(driver, [a, b], "RA Player 1")).toEqual([{ tid: a, id: p.id, active: true }]);
    expect(await driver.getPlayers(b)).toHaveLength(4);
    // A's round 1: the game kept, no bye next to it.
    const r1 = await driver.getRound(a, 1);
    expect((r1.pairings ?? []).filter((x) => x.whitePlayerId === p.id || x.blackPlayerId === p.id)).toEqual([
      expect.objectContaining({ id: game.id, result: game.result }),
    ]);
    // The next round of A pairs the returned player.
    const r2 = await driver.rawRequest("POST", `/api/tournaments/${a}/rounds`);
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
    expect(pairingOf(r2.body as RoundData, p.id)).toBeDefined();
  });
});
