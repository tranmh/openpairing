import { test, expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { forceComplete, postRound, type BlockedBody, type RawResponse } from "../../../helpers/blocks";
import { closingSweep, keyOf, loadAltbach, pid, tracked, type AltbachContext, type Tracked } from "../../../helpers/altbach";
import {
  createAltbachField,
  expectRoundSane,
  expectSurfacesAgree,
  gamesOf,
  listPlayers,
  playOpenGames,
  roundRows,
  seated,
  syncSweepRounds,
  tournamentState,
} from "./02-helpers";
import { addCollaborator, brief, HEAD_START, invariants, Outcomes, race, staggered } from "./09-helpers";

/**
 * The Altbach day, WJPT U12 (15 players, 5 rounds, SWISS): two arbiters run
 * the tournament together — the owner and a collaborator (FULL permission)
 * — and click at the same moment. Every race is repeated on fresh rounds
 * (races are probabilistic); after every race the invariants hold: nobody
 * twice in a round, every round's status matches its games, the standings
 * equal the points of the round rows, and no request answered ≥ 500. The
 * outcome counts of each race are attached as annotations.
 *
 * A third arbiter without a collaboration may read everything and change
 * nothing (403).
 */

test.describe.configure({ retries: 0 });

const FIXTURE = "wjpt-u12" as const;
/** U12 has five unrated players: the default policy answers a bare 400 (FINDING-03). */
const UNRATED = { unratedHandling: "SORT_TO_END" };

interface Team {
  owner: Tracked;
  collab: Tracked;
  ctx: AltbachContext;
}

async function setup(
  driver: TournamentDriver,
  arbiterFactory: () => Promise<{ driver: TournamentDriver; email: string }>,
  rounds = 5,
): Promise<Team> {
  const owner = tracked(driver);
  const ctx = await createAltbachField(owner.driver, loadAltbach(FIXTURE), { fields: UNRATED, rounds });
  const second = await arbiterFactory();
  await addCollaborator(owner.driver, ctx.tournamentId, second.email);
  return { owner, collab: tracked(second.driver), ctx };
}

const activeIds = async (driver: TournamentDriver, tid: string) =>
  (await listPlayers(driver, tid)).filter((p) => p.active !== false).map((p) => p.id);

/** Rounds that exist (not PENDING), by number. */
async function roundNumbers(driver: TournamentDriver, tid: string): Promise<number[]> {
  return (await tournamentState(driver, tid)).roundsList.map((r) => r.roundNumber);
}

const codeOf = (res: RawResponse) => {
  const body = res.body as Partial<BlockedBody> | null;
  return body?.block?.code ?? body?.code ?? null;
};

/** A results PATCH, not asserted. */
const enter = (driver: TournamentDriver, tid: string, n: number, results: { pairingId: string; result: string }[]) => () =>
  driver.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, { results });

test.describe("Altbach day — WJPT U12, two arbiters at the same time", () => {
  test("generation races: both generate, a preview commit against a generation, a delete against a generation; the same game entered twice", async ({
    driver,
    arbiterFactory,
  }) => {
    test.setTimeout(900_000);
    const { owner, collab, ctx } = await setup(driver, arbiterFactory);
    const tid = ctx.tournamentId;
    const o = owner.driver;
    const c = collab.driver;
    const generate = new Outcomes();
    const previewVsGenerate = new Outcomes();
    const deleteVsGenerate = new Outcomes();
    const sameGame = new Outcomes();

    for (let n = 1; n <= 5; n++) {
      await test.step(`round ${n}: ${n % 2 ? "both arbiters generate it" : "the owner commits a preview while the collaborator generates"}`, async () => {
        let answers: RawResponse[];
        let previewed: string[] | null = null;
        if (n % 2) {
          answers = await race(() => postRound(o, tid), () => postRound(c, tid));
        } else {
          const p = await o.rawRequest("POST", `/api/tournaments/${tid}/rounds?preview=1`, {});
          expect(p.status, JSON.stringify(p.body).slice(0, 300)).toBe(200);
          const preview = p.body as { previewHash: string; previewToken: string; rounds: { pairings: { boardNumber: number; whitePlayer: { id: string }; blackPlayer: { id: string } | null }[] }[] };
          previewed = preview.rounds[0].pairings.map((x) => `${x.boardNumber}:${x.whitePlayer.id}-${x.blackPlayer?.id ?? "bye"}`).sort();
          answers = await race(
            () => postRound(o, tid, { body: { previewHash: preview.previewHash, previewToken: preview.previewToken } }),
            () => postRound(c, tid),
          );
        }
        (n % 2 ? generate : previewVsGenerate).add(answers.map(brief).join(" / "));
        expect(answers.map((a) => a.status).sort(), answers.map(brief).join(" / ")).toEqual([201, 409]);
        const loser = answers.find((a) => a.status === 409)!;
        expect(["ROUND_ALREADY_CREATED", "PREVIOUS_ROUND_INCOMPLETE", "PREVIEW_STALE"]).toContain(codeOf(loser));
        expect(await roundNumbers(o, tid)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
        const rounds = await invariants(o, ctx, `R${n} generated`);
        expectRoundSane(ctx, rounds, n, { mustSeat: await activeIds(o, tid), engine: true });
        if (previewed && answers[0].status === 201) {
          // The owner's commit won: exactly the previewed round.
          const shape = (rounds[n - 1].pairings ?? []).map((x) => `${x.boardNumber}:${x.whitePlayerId}-${x.blackPlayerId ?? "bye"}`).sort();
          expect(shape).toEqual(previewed);
        }
      });

      await test.step(`round ${n}: the owner deletes it while the collaborator generates`, async () => {
        const [del, gen] = await staggered(
          HEAD_START[n - 1],
          () => o.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/${n}`),
          () => postRound(c, tid),
        );
        deleteVsGenerate.add(`${brief(del)} / ${brief(gen)}`);
        expect(del.status, JSON.stringify(del.body)).toBeLessThan(500);
        expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(500);
        if (gen.status === 409) {
          expect(["PREVIOUS_ROUND_INCOMPLETE", "ROUND_ALREADY_CREATED"]).toContain(codeOf(gen));
        } else if (gen.status !== 201) {
          // roundsChangedDuringGeneration and the like: an explained refusal with an error text.
          expect((gen.body as { error?: string }).error, JSON.stringify(gen.body)).toBeTruthy();
        }
        const numbers = await roundNumbers(o, tid);
        expect(numbers, `${brief(del)} / ${brief(gen)}`).toEqual(numbers.map((_, i) => i + 1));
        if (!numbers.includes(n)) {
          expect((await postRound(o, tid)).status).toBe(201);
        }
        expect(await roundNumbers(o, tid)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
        const rounds = await invariants(o, ctx, `R${n} delete vs generate`);
        expectRoundSane(ctx, rounds, n, { mustSeat: await activeIds(o, tid), engine: true });
      });

      await test.step(`round ${n}: results; both arbiters enter the last game at once, with different results`, async () => {
        const round = await roundRows(o, tid, n);
        const games = gamesOf(round).sort((a, b) => a.boardNumber - b.boardNumber);
        const last = games.pop()!;
        const res = await c.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, {
          results: games.map((g, i) => ({ pairingId: g.id, result: ["WHITE_WIN", "BLACK_WIN", "DRAW"][i % 3] })),
        });
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        const [a, b] = await race(
          enter(o, tid, n, [{ pairingId: last.id, result: "WHITE_WIN" }]),
          enter(c, tid, n, [{ pairingId: last.id, result: "BLACK_WIN" }]),
        );
        sameGame.add(`${brief(a)} / ${brief(b)}`);
        for (const x of [a, b]) expect([200, 400, 409], brief(x)).toContain(x.status);
        expect([a, b].some((x) => x.status === 200)).toBe(true);
        const after = await roundRows(o, tid, n);
        const final = after.pairings!.find((p) => p.id === last.id)!.result;
        if (a.status === 200 && b.status !== 200) expect(final).toBe("WHITE_WIN");
        if (b.status === 200 && a.status !== 200) expect(final).toBe("BLACK_WIN");
        expect(["WHITE_WIN", "BLACK_WIN"]).toContain(final);
        expect(after.status).toBe("COMPLETED");
        await invariants(o, ctx, `R${n} results`);
      });
    }

    generate.annotate("race: both generate");
    previewVsGenerate.annotate("race: preview commit vs generate");
    deleteVsGenerate.annotate("race: delete vs generate");
    sameGame.annotate("race: same game, two results");

    await test.step("the tournament is complete; every surface agrees; closing sweep", async () => {
      expect((await tournamentState(o, tid)).status).toBe("COMPLETED");
      await expectSurfacesAgree(o, ctx, "end");
      await syncSweepRounds(o, ctx);
      await closingSweep(o, ctx);
    });
    owner.expectNoServerErrors();
    collab.expectNoServerErrors();
  });

  test("result-entry races: regenerate, a pairing edit, a round delete and force-complete each against a result entry", async ({
    driver,
    arbiterFactory,
  }) => {
    test.setTimeout(900_000);
    const { owner, collab, ctx } = await setup(driver, arbiterFactory);
    const tid = ctx.tournamentId;
    const o = owner.driver;
    const c = collab.driver;
    const regenVsResult = new Outcomes();
    const editVsResult = new Outcomes();
    const deleteVsResult = new Outcomes();
    const forceVsResult = new Outcomes();

    for (let n = 1; n <= 5; n++) {
      await test.step(`round ${n}: regenerate (owner) against a result (collaborator)`, async () => {
        expect((await postRound(o, tid)).status).toBe(201);
        const g = gamesOf(await roundRows(o, tid, n))[0];
        const [regen, result] = await staggered(
          HEAD_START[n - 1],
          () => o.rawRequest("POST", `/api/tournaments/${tid}/rounds/${n}/regenerate`, {}),
          enter(c, tid, n, [{ pairingId: g.id, result: "DRAW" }]),
        );
        regenVsResult.add(`${brief(regen)} / ${brief(result)}`);
        expect(regen.status, JSON.stringify(regen.body)).toBeLessThan(500);
        expect(result.status, JSON.stringify(result.body)).toBeLessThan(500);
        const round = await roundRows(o, tid, n);
        const row = round.pairings!.find((p) => p.id === g.id);
        if (result.status === 200) {
          // The entered result exists on the game it was entered for — not lost, not moved.
          expect(row, "the game with the entered result is still there").toBeDefined();
          expect(row).toMatchObject({ whitePlayerId: g.whitePlayerId, blackPlayerId: g.blackPlayerId, result: "DRAW" });
        }
        if (regen.status === 200) expect(result.status).not.toBe(200);
        const rounds = await invariants(o, ctx, `R${n} regenerate vs result`);
        expectRoundSane(ctx, rounds, n, { mustSeat: await activeIds(o, tid), engine: true });
      });

      await test.step(`round ${n}: a result (owner) against a pairing edit of the same game (collaborator)`, async () => {
        const round = await roundRows(o, tid, n);
        const g = gamesOf(round).find((p) => p.result === "NOT_PLAYED")!;
        const [edit, result] = await staggered(
          HEAD_START[n - 1],
          () =>
            c.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}/pairings`, {
              updates: [{ pairingId: g.id, whitePlayerId: g.blackPlayerId, blackPlayerId: g.whitePlayerId, boardNumber: g.boardNumber }],
            }),
          enter(o, tid, n, [{ pairingId: g.id, result: "WHITE_WIN" }]),
        );
        editVsResult.add(`${brief(result)} / ${brief(edit)}`);
        expect(result.status, JSON.stringify(result.body)).toBeLessThan(500);
        expect(edit.status, JSON.stringify(edit.body)).toBeLessThan(500);
        const row = (await roundRows(o, tid, n)).pairings!.find((p) => p.id === g.id)!;
        if (edit.status === 409) expect(codeOf(edit)).toBe("PAIRING_HAS_RESULT");
        if (result.status === 200 && edit.status === 200) {
          // Both went through: the edit first (a result locks the game), then the result on the edited game.
          expect(row).toMatchObject({ whitePlayerId: g.blackPlayerId, result: "WHITE_WIN" });
        } else if (result.status === 200) {
          expect(row).toMatchObject({ whitePlayerId: g.whitePlayerId, result: "WHITE_WIN" });
        } else if (edit.status === 200) {
          expect(row).toMatchObject({ whitePlayerId: g.blackPlayerId, result: "NOT_PLAYED" });
        }
        await invariants(o, ctx, `R${n} result vs edit`);
      });

      await test.step(`round ${n}: a result (collaborator) against deleting the round (owner)`, async () => {
        const round = await roundRows(o, tid, n);
        const g = gamesOf(round).find((p) => p.result === "NOT_PLAYED")!;
        const [del, result] = await staggered(
          HEAD_START[n - 1],
          () => o.rawRequest("DELETE", `/api/tournaments/${tid}/rounds/${n}`),
          enter(c, tid, n, [{ pairingId: g.id, result: "BLACK_WIN" }]),
        );
        deleteVsResult.add(`${brief(del)} / ${brief(result)}`);
        expect(del.status, JSON.stringify(del.body)).toBeLessThan(500);
        expect(result.status, JSON.stringify(result.body)).toBeLessThan(500);
        const numbers = await roundNumbers(o, tid);
        if (del.status === 200) {
          expect(numbers).not.toContain(n);
          expect([200, 404]).toContain(result.status);
          expect((await postRound(o, tid)).status).toBe(201);
        } else {
          expect(numbers).toContain(n);
        }
        const rounds = await invariants(o, ctx, `R${n} delete vs result`);
        expectRoundSane(ctx, rounds, n, { mustSeat: await activeIds(o, tid), engine: true });
      });

      await test.step(`round ${n}: two games left; force-complete (owner) against a result for one of them (collaborator)`, async () => {
        const round = await roundRows(o, tid, n);
        const open = gamesOf(round).filter((p) => p.result === "NOT_PLAYED").sort((a, b) => a.boardNumber - b.boardNumber);
        const [ga, gb] = open.slice(-2);
        const rest = open.slice(0, -2);
        if (rest.length > 0) {
          const res = await o.rawRequest("PATCH", `/api/tournaments/${tid}/rounds/${n}`, {
            results: rest.map((g) => ({ pairingId: g.id, result: "WHITE_WIN" })),
          });
          expect(res.status, JSON.stringify(res.body)).toBe(200);
        }
        const [forced, result] = await staggered(
          HEAD_START[n - 1],
          () => forceComplete(o, tid, n, { acknowledge: ["FORCE_COMPLETE_ROUND"] }),
          enter(c, tid, n, [{ pairingId: ga.id, result: "BLACK_WIN" }]),
        );
        forceVsResult.add(`${brief(forced)} / ${brief(result)}`);
        expect(forced.status, JSON.stringify(forced.body)).toBeLessThan(500);
        expect(result.status, JSON.stringify(result.body)).toBeLessThan(500);
        const after = await roundRows(o, tid, n);
        const a = after.pairings!.find((p) => p.id === ga.id)!.result;
        const b = after.pairings!.find((p) => p.id === gb.id)!.result;
        // A result entered while the force waited is kept, never overwritten.
        if (result.status === 200) expect(a).toBe("BLACK_WIN");
        else expect(a).toBe("DOUBLE_FORFEIT");
        if (forced.status === 200) {
          expect(b).toBe("DOUBLE_FORFEIT");
          expect(after.status).toBe("COMPLETED");
        } else {
          // The result completed nothing (one game still open): the force must have won or been explained.
          expect(forced.status, brief(forced)).toBe(200);
        }
        await invariants(o, ctx, `R${n} force vs result`);
      });
    }

    regenVsResult.annotate("race: regenerate vs result");
    editVsResult.annotate("race: result vs pairing edit");
    deleteVsResult.annotate("race: delete vs result");
    forceVsResult.annotate("race: force-complete vs result");

    await test.step("the end: every surface agrees; closing sweep", async () => {
      await expectSurfacesAgree(o, ctx, "end");
      await syncSweepRounds(o, ctx);
      await closingSweep(o, ctx, { expectedOverrides: ["FORCE_COMPLETE_ROUND"] });
    });
    owner.expectNoServerErrors();
    collab.expectNoServerErrors();
  });

  test("roster races: generate while the other withdraws or reinstates a player; latecomers by both arbiters", async ({
    driver,
    arbiterFactory,
  }) => {
    test.setTimeout(900_000);
    const { owner, collab, ctx } = await setup(driver, arbiterFactory);
    const tid = ctx.tournamentId;
    const o = owner.driver;
    const c = collab.driver;
    const withdrawVsGenerate = new Outcomes();
    const reinstateVsGenerate = new Outcomes();
    const withdrawn = new Set<string>();
    // Players who leave and come back: one per odd round (and back the round after).
    const movers = ["A131", "A134", "A139"].map((k) => pid(ctx, k));
    let lateCount = 0;

    for (let n = 1; n <= 5; n++) {
      const leaving = n % 2 === 1;
      const who = movers[Math.floor((n - 1) / 2)];
      await test.step(`round ${n}: generate (owner) while the collaborator ${leaving ? "withdraws" : "reinstates"} ${keyOf(ctx, who)}`, async () => {
        const [gen, flip] = await staggered(
          HEAD_START[n - 1],
          () => postRound(o, tid),
          () => c.rawRequest("PATCH", `/api/tournaments/${tid}/players/${who}`, { active: !leaving }),
        );
        (leaving ? withdrawVsGenerate : reinstateVsGenerate).add(`${brief(gen)} / ${brief(flip)}`);
        expect(flip.status, JSON.stringify(flip.body)).toBe(200);
        if (leaving) withdrawn.add(who);
        else withdrawn.delete(who);
        if (gen.status !== 201) {
          expect(gen.status, JSON.stringify(gen.body)).toBe(409);
          expect(["ENTRANTS_CHANGED_DURING_GENERATION", "PARTICIPANTS_CHANGED_DURING_GENERATION"]).toContain(codeOf(gen));
          expect(await roundNumbers(o, tid)).toEqual(Array.from({ length: n - 1 }, (_, i) => i + 1));
          expect((await postRound(o, tid)).status).toBe(201);
        }
        const round = await roundRows(o, tid, n);
        const ids = seated(round);
        test.info().annotations.push({
          type: `R${n} ${keyOf(ctx, who)} seated`,
          description: `${ids.includes(who)} (generation ${brief(gen)})`,
        });
        // Everyone active is in the round — except the one flipped during the race (either way is a
        // consistent order: the change landed before or after the round).
        const active = (await activeIds(o, tid)).filter((id) => id !== who);
        const rounds = await invariants(o, ctx, `R${n} roster race`);
        expectRoundSane(ctx, rounds, n, {
          mustSeat: active,
          mustNotSeat: [...withdrawn].filter((id) => id !== who),
          engine: true,
        });
        if (gen.status !== 201) {
          // Refused and generated again: the change is in the new round.
          expect(ids.includes(who)).toBe(!leaving);
        }
        if (!leaving && gen.status === 201 && !ids.includes(who)) {
          // Reinstated after the round committed (FINDING-13: a reinstatement
          // before that is seated, or refuses the generation): the answer
          // says the round was paired without them.
          expect((flip.body as { notice?: { code: string } | null }).notice?.code, brief(flip)).toBe("REINSTATED_OPEN_ROUND");
        }
      });

      await test.step(`round ${n}: two latecomers at the same moment while round ${n} is paired (S09-1 fixed: two starting ranks)`, async () => {
        if (n % 2 === 1 && n !== 1) return;
        const round = await roundRows(o, tid, n);
        const open = round.status !== "COMPLETED";
        const missed = Array.from({ length: open ? n - 1 : n }, (_, i) => ({ roundNumber: i + 1, result: "ZERO_POINT_BYE" }));
        const body = (name: string) => ({ name, ratingNational: 0, ratingInternational: 0, ...(missed.length ? { missedRounds: missed } : {}) });
        const names = [`Player L${++lateCount}`, `Player L${++lateCount}`];
        const answers = await race(
          () => o.rawRequest("POST", `/api/tournaments/${tid}/players`, body(names[0])),
          () => c.rawRequest("POST", `/api/tournaments/${tid}/players`, body(names[1])),
        );
        for (const a of answers) expect(a.status, JSON.stringify(a.body)).toBe(201);
        const players = await listPlayers(o, tid);
        const ranks = players.map((p) => p.startingRank);
        expect(new Set(ranks).size, `starting ranks unique: ${ranks.sort((x, y) => x - y)}`).toBe(players.length);
        for (const a of answers) {
          const added = a.body as { id: string; name: string; notice?: { code: string } | null };
          ctx.playerIdByKey.set(added.name.replace("Player ", ""), added.id);
          ctx.keyByPlayerId.set(added.id, added.name.replace("Player ", ""));
          if (round.status !== "COMPLETED") expect(added.notice?.code).toBe("LATE_ENTRY_OPEN_ROUND");
          else expect(added.notice ?? null).toBeNull();
        }
        await invariants(o, ctx, `R${n} two late entries`);
      });

      await test.step(`round ${n}: results`, async () => {
        await playOpenGames(c, tid, n, 900 + n);
        expect((await roundRows(o, tid, n)).status).toBe("COMPLETED");
        await invariants(o, ctx, `R${n} completed`);
      });
    }

    withdrawVsGenerate.annotate("race: withdraw vs generate");
    reinstateVsGenerate.annotate("race: reinstate vs generate");

    await test.step("the end: every surface agrees; closing sweep", async () => {
      await expectSurfacesAgree(o, ctx, "end");
      await syncSweepRounds(o, ctx);
      await closingSweep(o, ctx);
    });
    owner.expectNoServerErrors();
    collab.expectNoServerErrors();
  });

  // S09-1 (fixed, Altbach FINDING-11): `POST …/players` read the highest
  // starting rank before its transaction, so two arbiters entering a
  // latecomer at the same moment both got the same starting rank. Every
  // entering transaction (add, bulk import, registration approval) now reads
  // the maximum under the Tournament row (src/lib/starting-rank.ts): the
  // second waits for the first and takes the next number.
  test("S09-1 (fixed): two late entries at the same moment get two starting ranks", async ({ driver, arbiterFactory }) => {
    test.setTimeout(300_000);
    const { owner, collab, ctx } = await setup(driver, arbiterFactory);
    const tid = ctx.tournamentId;
    const o = owner.driver;
    const c = collab.driver;
    expect((await postRound(o, tid)).status).toBe(201);
    await playOpenGames(o, tid, 1, 21);
    const outcomes = new Outcomes();
    for (let i = 1; i <= 5; i++) {
      const body = (name: string) => ({
        name,
        ratingNational: 0,
        ratingInternational: 0,
        missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
      });
      const answers = await race(
        () => o.rawRequest("POST", `/api/tournaments/${tid}/players`, body(`Player Twin ${i}a`)),
        () => c.rawRequest("POST", `/api/tournaments/${tid}/players`, body(`Player Twin ${i}b`)),
      );
      for (const a of answers) expect(a.status, JSON.stringify(a.body)).toBe(201);
      const ranks = answers.map((a) => (a.body as { startingRank: number }).startingRank);
      outcomes.add(ranks[0] === ranks[1] ? "same rank" : "distinct ranks");
      expect(ranks[0], `try ${i}: two starting ranks`).not.toBe(ranks[1]);
    }
    outcomes.annotate("race: two late entries");
    const players = await listPlayers(o, tid);
    const trf = String((await o.rawRequest("GET", `/api/tournaments/${tid}/export/trf`)).body);
    const numbers = trf.split("\n").filter((l) => l.startsWith("001")).map((l) => l.slice(4, 8).trim());
    test.info().annotations.push({ type: "trf-001-numbers", description: `${numbers.length} lines, ${new Set(numbers).size} distinct` });
    owner.expectNoServerErrors();
    collab.expectNoServerErrors();
    const ranks = players.map((p) => p.startingRank).sort((a, b) => a - b);
    expect(ranks, "starting ranks 1..n, each once").toEqual(players.map((_, i) => i + 1));
  });

  test("another account (no collaboration) reads and changes nothing", async ({ driver, arbiterFactory }) => {
    test.setTimeout(300_000);
    const owner = tracked(driver);
    const o = owner.driver;
    const ctx = await createAltbachField(o, loadAltbach(FIXTURE), { fields: UNRATED });
    const tid = ctx.tournamentId;
    expect((await postRound(o, tid)).status).toBe(201);
    await playOpenGames(o, tid, 1, 11);
    expect((await postRound(o, tid)).status).toBe(201);
    const r2 = await roundRows(o, tid, 2);
    const g = gamesOf(r2)[0];
    const p1 = pid(ctx, "A127");
    const foreign = tracked((await arbiterFactory()).driver);
    const f = foreign.driver;

    const snapshot = async () => {
      const backup = (await o.rawRequest("GET", `/api/tournaments/${tid}/export/backup`)).body as Record<string, unknown>;
      for (const volatile of ["exportedAt", "generatedAt", "createdAt"]) delete backup[volatile];
      return JSON.stringify(backup);
    };
    const before = await snapshot();

    await test.step("reads are refused with 403; the public JSON is open", async () => {
      for (const path of [
        `/api/tournaments/${tid}`,
        `/api/tournaments/${tid}/players`,
        `/api/tournaments/${tid}/rounds/1`,
        `/api/tournaments/${tid}/rounds/2`,
        `/api/tournaments/${tid}/standings`,
        `/api/tournaments/${tid}/rounds/next/readiness`,
        `/api/tournaments/${tid}/export/trf`,
        `/api/public/tournaments/${ctx.publicSlug}/standings.json`,
      ]) {
        const res = await f.rawRequest("GET", path);
        expect(res.status, `${path}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(path.startsWith("/api/public/") ? 200 : 403);
      }
    });

    await test.step("every mutation is refused with 403", async () => {
      const t = `/api/tournaments/${tid}`;
      const attempts: [string, string, unknown][] = [
        ["POST", `${t}/rounds`, undefined],
        ["POST", `${t}/rounds?manual=1&ack=PREVIOUS_ROUND_INCOMPLETE`, undefined],
        ["POST", `${t}/rounds?preview=1`, {}],
        ["PATCH", `${t}/rounds/2`, { results: [{ pairingId: g.id, result: "WHITE_WIN" }] }],
        ["PATCH", `${t}/rounds/2`, { action: "forceComplete", acknowledge: ["FORCE_COMPLETE_ROUND"] }],
        ["PATCH", `${t}/rounds/1`, { action: "reopen" }],
        ["DELETE", `${t}/rounds/2`, undefined],
        ["PATCH", `${t}/rounds/2/pairings`, { deletions: [g.id] }],
        ["POST", `${t}/rounds/2/regenerate`, {}],
        ["POST", `${t}/rounds/2/regenerate`, { keepPaired: true }],
        ["PUT", `${t}/rounds/2/exclusions`, { playerIds: [p1] }],
        ["POST", `${t}/rounds/2/pairings/swap-colors`, { pairingId: g.id }],
        ["POST", `${t}/players`, { name: "Intruder", ratingNational: 0, ratingInternational: 0 }],
        ["POST", `${t}/players/bulk`, { players: [{ name: "Intruder", ratingNational: 0, ratingInternational: 0 }] }],
        ["PATCH", `${t}/players/${p1}`, { active: false }],
        ["PUT", `${t}/players/${p1}`, { name: "Renamed" }],
        ["DELETE", `${t}/players/${p1}`, undefined],
        ["DELETE", `${t}/players`, undefined],
        ["PATCH", `${t}/players/bulk-active`, { playerIds: [p1], active: false }],
        ["POST", `${t}/players/resort`, { mode: "RANDOM", confirmSlug: ctx.publicSlug }],
        ["PUT", `${t}/players/${p1}/missed-rounds`, { missedRounds: [{ roundNumber: 1, result: "BYE" }] }],
        ["PUT", t, { name: "Hijacked" }],
        ["DELETE", `${t}?confirmSlug=${ctx.publicSlug}`, undefined],
        ["POST", `${t}/collaborators`, { userId: "x", permission: "FULL" }],
        ["PUT", `${t}/categories`, { categories: [] }],
        ["PUT", `${t}/prizes`, { prizes: [{ place: 1, amount: 10 }] }],
        ["PUT", `${t}/tiebreaks`, { tiebreaks: [] }],
        ["PUT", `${t}/forbidden-pairs`, { pairs: [] }],
        ["POST", `${t}/check-ins/mark-absent`, undefined],
        ["POST", `${t}/reset`, { confirmSlug: ctx.publicSlug }],
        ["POST", `${t}/backups`, {}],
        ["POST", `${t}/rounds/2/fill-random`, {}],
        ["PUT", `${t}/event`, { eventId: null }],
      ];
      const notRefused: string[] = [];
      for (const [method, path, body] of attempts) {
        const res = await f.rawRequest(method, path, body);
        if (res.status !== 403) notRefused.push(`${method} ${path.replace(t, "")} → ${brief(res)}`);
      }
      expect(notRefused, "mutations a foreign arbiter was not refused (403)").toEqual([]);
    });

    await test.step("nothing changed (the owner's backup export is identical)", async () => {
      expect(await snapshot()).toBe(before);
      expect((await roundRows(o, tid, 2)).pairings!.find((p) => p.id === g.id)?.result).toBe("NOT_PLAYED");
      expect((await listPlayers(o, tid)).every((p) => p.active !== false)).toBe(true);
    });
    owner.expectNoServerErrors();
    foreign.expectNoServerErrors();
  });
});

export type { RoundData };
