import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import {
  listStages,
  closeStage,
  playScoreStageRounds,
  playBracketStageToCompletion,
} from "../../../helpers/stage-helpers";

/**
 * Operations on a multi-stage pipeline — backup round-trip, copy, stage-aware
 * exports (TRF/Excel) and the kiosk snapshot — none of which had ANY e2e
 * coverage before this file (docs/plans/multi-stage-pipeline.md §Backup,
 * §Copy, §Exports; the kiosk side is docs/plans/kiosk-mode.md).
 *
 * Every test builds its own fresh "mid-pipeline" tournament via
 * `buildMidPipeline` below: Swiss (3 rounds, TOP_K 4) → KO (2 rounds), the
 * Swiss qualifier played AND closed, KO round 1 generated with results
 * submitted, but the KO stage deliberately NOT finished (round 2 still
 * outstanding). That is the richest state a pipeline can be in short of full
 * completion: two stages in two different statuses (COMPLETED, ACTIVE),
 * StageSlots on both, and rounds that belong to different stages under one
 * continuous round-number sequence (1-3 Swiss, 4 KO). Backup/copy/export/
 * kiosk all have to make sense of that simultaneously.
 *
 * Where the source code (read while authoring this spec, not guessed at)
 * shows a real product gap — the copy route dropping the stage pipeline
 * entirely — the assertion below still encodes the INTENDED contract and is
 * expected to fail loudly with a clear message until that gap is closed,
 * rather than being softened to match the gap.
 */

const SWISS_ROUNDS = 3;
const PLAYER_COUNT = 10;
const K = 4;
const KO_ROUNDS = Math.log2(K); // 2 — a decided bracket for 4 entrants.

const knockoutConfig = {
  pairingSystem: "KNOCKOUT" as const,
  bracketFormat: "SINGLE_ELIMINATION" as const,
};

function topK(k: number) {
  return {
    kind: "TOP_K" as const,
    k,
    seeding: "PRESERVE_RANK" as const,
    tieAtCut: "TIEBREAK" as const,
  };
}

interface MidPipeline {
  tournamentId: string;
  swissStageId: string;
  koStageId: string;
}

/**
 * Build the mid-pipeline state described in the file header. Reused by every
 * test in this file so each gets its own tournament (no shared/leaking state
 * across tests, same convention as stage-transition.spec.ts).
 */
async function buildMidPipeline(
  driver: TournamentDriver,
  request: APIRequestContext,
): Promise<MidPipeline> {
  const tournament = await driver.createTournament(
    new TournamentBuilder().swiss().withRounds(SWISS_ROUNDS).build(),
  );

  const initialStages = await listStages(request, tournament.id);
  const swissStageId = initialStages[0].id;

  const patch = await request.patch(
    `/api/tournaments/${tournament.id}/stages/${swissStageId}`,
    { data: { transitionRule: topK(K) } },
  );
  expect(patch.status(), await patch.text()).toBe(200);

  const koRes = await request.post(`/api/tournaments/${tournament.id}/stages`, {
    data: { name: "K.o.-Runde", rounds: 0, config: knockoutConfig, transitionRule: null },
  });
  expect(koRes.status(), await koRes.text()).toBe(201);
  const koStageId = ((await koRes.json()) as { id: string }).id;

  await driver.addPlayersBulk(tournament.id, generatePlayers(PLAYER_COUNT));

  // Play + close the Swiss qualifier — rounds 1..3.
  await playScoreStageRounds(driver, tournament.id, SWISS_ROUNDS);
  await closeStage(request, tournament.id, swissStageId);

  // KO round 1 (global round 4): generated and decided, but this is the LAST
  // thing this helper does — the KO stage is left ACTIVE with one round
  // (the final) still to play. No trailing "complete the stage" POST here;
  // that is precisely the state this file exists to exercise mid-flight.
  const round = await driver.generateRound(tournament.id);
  const pairings = await driver.getPairings(tournament.id, round.roundNumber);
  await driver.submitResults(tournament.id, round.roundNumber, allWhiteWins(pairings));

  return { tournamentId: tournament.id, swissStageId, koStageId };
}

/** Pull the TRF16 `XXR <n>` round-count line out of a TRF export body. */
function trfRoundCount(trf: string): number {
  const match = trf.match(/^XXR (\d+)/m);
  expect(match, `no XXR line found in TRF body:\n${trf.slice(0, 300)}`).toBeTruthy();
  return Number(match![1]);
}

test.describe("Stage pipeline operations — backup, copy, exports, kiosk", () => {
  test("backup round-trip: restored tournament keeps stages, slots and the KO round, and is still playable", async ({
    driver,
    request,
  }) => {
    test.setTimeout(180_000);

    const { tournamentId, koStageId } = await buildMidPipeline(driver, request);

    const originalStages = await listStages(request, tournamentId);
    expect(originalStages).toHaveLength(2);
    const byIndexOriginal = new Map(originalStages.map((s) => [s.index, s]));
    expect(byIndexOriginal.get(0)?.status).toBe("COMPLETED");
    expect(byIndexOriginal.get(1)?.status).toBe("ACTIVE");

    const backup = await driver.exportBackup(tournamentId);
    // src/lib/backup.ts's `buildBackupJson` DOES serialize Stage/StageGroup/
    // StageSlot (the `stages` key, read while authoring this spec) — pin that
    // contract here so a future regression that drops the field is caught by
    // this spec instead of surfacing as silently-lost stage state on restore.
    expect(
      Array.isArray(backup.stages),
      "backup.ts must serialize the stage pipeline (Stage/StageGroup/StageSlot) via buildBackupJson's `stages` key",
    ).toBe(true);
    expect((backup.stages as unknown[]).length).toBe(2);

    const imported = await driver.importBackup(backup);
    expect(imported.id).toBeTruthy();
    expect(imported.id).not.toBe(tournamentId);

    const restoredStages = await listStages(request, imported.id);
    expect(restoredStages).toHaveLength(2);
    const byIndexRestored = new Map(restoredStages.map((s) => [s.index, s]));

    for (const index of [0, 1] as const) {
      const orig = byIndexOriginal.get(index)!;
      const restored = byIndexRestored.get(index)!;
      expect(restored.name).toBe(orig.name);
      expect(restored.pairingSystem).toBe(orig.pairingSystem);
      expect(restored.status).toBe(orig.status);
      expect(restored.rounds).toBe(orig.rounds);
      expect(restored.transitionRule).toEqual(orig.transitionRule);
      expect(restored._count?.slots).toBe(orig._count?.slots);
    }

    // The already-played KO round (global round 4) survived the round trip.
    const restoredKoRound = await driver.getRound(imported.id, SWISS_ROUNDS + 1);
    expect(restoredKoRound.status).toBe("COMPLETED");

    // Strongest possible round-trip assertion: the restored pipeline is not
    // just structurally intact, it is still PLAYABLE end to end. Finish the
    // one remaining KO round (round 1 was already played before the backup
    // was taken, so only KO_ROUNDS - 1 remain).
    const restoredKoStageId = byIndexRestored.get(1)!.id;
    const completion = await playBracketStageToCompletion(
      driver,
      request,
      imported.id,
      KO_ROUNDS - 1,
    );
    expect(completion.status, JSON.stringify(completion.body)).toBe(200);

    const finalStages = await listStages(request, imported.id);
    expect(finalStages.find((s) => s.id === restoredKoStageId)?.status).toBe("COMPLETED");
    // Sanity: the koStageId captured before export is meaningless after restore
    // (ids are regenerated) — assert the ORIGINAL id is gone, the restored
    // pipeline uses its own.
    expect(finalStages.some((s) => s.id === koStageId)).toBe(false);
  });

  test("copy carries the pipeline DEFINITION (stages, systems, transition rule), reset to SETUP with no slots/rounds", async ({
    driver,
    request,
  }) => {
    test.setTimeout(180_000);

    const { tournamentId } = await buildMidPipeline(driver, request);
    const originalStages = await listStages(request, tournamentId);
    expect(originalStages).toHaveLength(2);

    const copy = await driver.copyTournament(tournamentId);
    expect(copy.id).toBeTruthy();
    expect(copy.id).not.toBe(tournamentId);

    const copyTournament = await driver.getTournament(copy.id);
    expect(copyTournament.status).toBe("SETUP");

    const copyStages = await listStages(request, copy.id);

    // INTENDED CONTRACT (docs/plans/multi-stage-pipeline.md §Copy): a copy is
    // a fresh SETUP shell, but it should keep the pipeline's DEFINITION (both
    // stages, their pairing systems, the qualifier's transition rule) so the
    // arbiter isn't forced to re-author Swiss→KO by hand. It resets progress
    // (no slots, no rounds) — never the shape of the pipeline itself.
    //
    // src/app/api/tournaments/[id]/copy/route.ts's `include` on the source
    // tournament (read while authoring this spec) has NO `stages` key at
    // all: Stage/StageGroup/StageSlot are never read from the source, let
    // alone written to the copy. That means today a copy of THIS tournament
    // silently reverts to a single implicit stage. The assertions below
    // encode the intended contract on purpose — if this gap has not been
    // fixed, it fails here loudly (not softened to "copy has >= 1 stage")
    // so the product gap stays visible instead of being quietly accepted.
    expect(
      copyStages.length,
      "Copy dropped the stage pipeline: src/app/api/tournaments/[id]/copy/route.ts " +
        "does not include Stage/StageGroup/StageSlot when cloning the source " +
        "tournament, so a copy of a multi-stage tournament reverts to a single " +
        "implicit stage instead of carrying the Swiss→KO definition forward.",
    ).toBe(originalStages.length);

    const systemsOriginal = originalStages
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((s) => s.pairingSystem);
    const systemsCopy = copyStages
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((s) => s.pairingSystem);
    expect(systemsCopy).toEqual(systemsOriginal);

    const swissOriginal = originalStages.find((s) => s.index === 0)!;
    const swissCopy = copyStages.find((s) => s.index === 0);
    expect(swissCopy?.transitionRule).toEqual(swissOriginal.transitionRule);

    // Progress must NOT be copied: every stage starts PENDING with no slots.
    for (const stage of copyStages) {
      expect(stage.status).toBe("PENDING");
      expect(stage._count?.slots ?? 0).toBe(0);
    }

    // No rounds either — round 1 must not exist on the copy.
    const round1 = await request.get(`/api/tournaments/${copy.id}/rounds/1`);
    expect(round1.status()).toBe(404);
  });

  test("stage-aware TRF export: a pipeline requires ?stageId=, the Swiss stage exports its own 3 rounds, the KO stage is rejected", async ({
    driver,
    request,
  }) => {
    test.setTimeout(180_000);

    const { tournamentId, swissStageId, koStageId } = await buildMidPipeline(driver, request);

    // Plain export, no ?stageId=: src/app/api/tournaments/[id]/export/trf/
    // route.ts gates a multi-stage tournament on `multiStage && !stage` and
    // refuses with `trfStageRequired` — TRF16 cannot represent a Swiss
    // qualifier plus a knockout in one file, so there is no "flatten
    // everything" fallback.
    const plain = await request.get(`/api/tournaments/${tournamentId}/export/trf`);
    expect(plain.status()).toBe(400);

    // The Swiss stage is a self-contained TRF event: its OWN 3 rounds,
    // renumbered 1..3 — never the tournament's global round count (4, which
    // would include the already-played KO round).
    const swissRes = await request.get(
      `/api/tournaments/${tournamentId}/export/trf?stageId=${swissStageId}`,
    );
    expect(swissRes.status(), await swissRes.text()).toBe(200);
    expect(swissRes.headers()["content-type"]).toContain("text/plain");
    const swissTrf = await swissRes.text();
    expect(trfRoundCount(swissTrf)).toBe(SWISS_ROUNDS);

    // The KO stage's pairing system (KNOCKOUT) is not TRF-exportable by
    // design (`isTrfExportableStageSystem` only allows Swiss/round-robin
    // stages) — the route answers 400, not a bracket squeezed into a Swiss
    // pairing table.
    const koRes = await request.get(
      `/api/tournaments/${tournamentId}/export/trf?stageId=${koStageId}`,
    );
    expect(koRes.status()).toBe(400);
  });

  test("stage-aware Excel export: standings on a pipeline return the per-stage workbook", async ({
    driver,
    request,
  }) => {
    test.setTimeout(180_000);

    const { tournamentId } = await buildMidPipeline(driver, request);

    // A pipeline has no single honest "standings" table (round numbering is
    // continuous across a Swiss qualifier and a knockout), so
    // src/app/api/tournaments/[id]/export/excel/route.ts substitutes the
    // stage-aware workbook (one sheet per stage + combined Gesamtwertung)
    // for exactly this report type. Smoke-test only: per-stage sheet content
    // is not cheaply assertable over the wire, so this checks the envelope
    // (200, correct content-type, a plausible non-trivial file size).
    const res = await request.get(
      `/api/tournaments/${tournamentId}/export/excel?type=standings`,
    );
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()["content-type"]).toContain(
      "spreadsheetml",
    );
    const body = await res.body();
    expect(body.length).toBeGreaterThan(1000);
  });

  test("kiosk snapshot: standings payload is stage-aware mid-pipeline", async ({
    driver,
    request,
  }) => {
    test.setTimeout(180_000);

    const { tournamentId, swissStageId, koStageId } = await buildMidPipeline(driver, request);

    // Tournaments are PUBLISHED by default (src/lib/validations/tournament.ts
    // `visibility: "PUBLISHED"`), and `resolvePublicTournament` accepts the
    // raw id as `slugOrId` — no explicit publish/slug step is needed to hit
    // the public kiosk snapshot route.
    const res = await request.get(
      `/api/public/tournaments/${tournamentId}/snapshot/standings`,
    );
    expect(res.status(), await res.text()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = await res.json();

    // Additive stage-aware fields (src/lib/kiosk/snapshots.ts
    // `KioskStageContext`, spread into every snapshot when the pipeline has
    // more than one stage): the whole pipeline's stage list plus which stage
    // is "on show" right now — the KO stage, since it is ACTIVE.
    expect(Array.isArray(body.stages)).toBe(true);
    expect((body.stages as Array<{ id: string }>)).toHaveLength(2);
    const stageIds = new Set(
      (body.stages as Array<{ id: string }>).map((s) => s.id),
    );
    expect(stageIds.has(swissStageId)).toBe(true);
    expect(stageIds.has(koStageId)).toBe(true);
    expect(body.activeStageId).toBe(koStageId);
    expect(body.stageId).toBe(koStageId);

    // The combined Endstand is deliberately absent: the pipeline's terminal
    // stage (KO) is still ACTIVE, not COMPLETED, so `finalRanking` must not
    // appear — a kiosk must never show a provisional table as the Endstand.
    expect(body.finalRanking).toBeUndefined();
  });
});
