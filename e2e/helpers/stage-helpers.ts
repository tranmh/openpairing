/**
 * Shared helpers for multi-stage pipeline specs — the list/close/play
 * patterns previously re-implemented per spec (extracted from
 * e2e/tests/api/tournaments/stage-transition.spec.ts). Helpers throw plain
 * Errors with the server body attached; assertions stay in the specs.
 */
import type { APIRequestContext } from "@playwright/test";
import type { TournamentDriver } from "../drivers/tournament-driver";
import { allWhiteWins } from "../data/result-generators";

export interface StageInfo {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  rounds: number;
  config: Record<string, unknown>;
  transitionRule: Record<string, unknown> | null;
  isPlayoff: boolean;
  groups: Array<{ id: string; index: number; label: string }>;
  _count?: { slots: number; roundsList: number };
}

export interface StageSeeding {
  seed: number;
  entryRank: number;
  playerId?: string;
  teamId?: string;
}

export interface CloseStageResult {
  seeding: StageSeeding[];
  qualifierIds: string[];
  slotsCreated: number;
  /** True when the cut was undecidable and the helper confirmed the top-k. */
  usedOverride: boolean;
  /** The raw close response body for extra assertions. */
  closed: Record<string, unknown>;
}

async function bodyOf(res: { json(): Promise<unknown>; text(): Promise<string> }) {
  try {
    return await res.json();
  } catch {
    return { raw: await res.text() };
  }
}

export async function listStages(
  request: APIRequestContext,
  tournamentId: string,
): Promise<StageInfo[]> {
  const res = await request.get(`/api/tournaments/${tournamentId}/stages`);
  if (!res.ok()) {
    throw new Error(`GET stages failed: ${res.status()} ${await res.text()}`);
  }
  const body = (await res.json()) as { stages?: StageInfo[] } | StageInfo[];
  return Array.isArray(body) ? body : (body.stages ?? []);
}

/**
 * Preview + close a stage in one call. On the 409
 * `STAGE_ARBITER_MUST_RESOLVE` branch it confirms the top-k of the server's
 * own ranking (the documented manual path). Optional `manualSeedOverrides`
 * are forwarded to the close call.
 */
export async function closeStage(
  request: APIRequestContext,
  tournamentId: string,
  stageId: string,
  opts: {
    manualSeedOverrides?: Array<{ entrantId: string; seed: number }>;
  } = {},
): Promise<CloseStageResult> {
  const previewRes = await request.get(
    `/api/tournaments/${tournamentId}/stages/${stageId}/qualifiers`,
  );
  const preview = (await bodyOf(previewRes)) as Record<string, unknown> & {
    previewHash?: string;
    k?: number;
    code?: string;
    ranking?: Array<{ playerId?: string; teamId?: string }>;
    details?: { previewHash?: string; tiedEntrantIds?: string[] };
  };

  let previewHash: string;
  let confirmedQualifierIds: string[] | undefined;
  let usedOverride = false;

  if (previewRes.status() === 200) {
    previewHash = preview.previewHash as string;
  } else if (
    previewRes.status() === 409 &&
    preview.code === "STAGE_ARBITER_MUST_RESOLVE"
  ) {
    // Undecidable cut: confirm the top-k of the server's ranking. The 409
    // body has no top-level `k` — it lives in details.expectedQualifierCount
    // (with rule.k as fallback).
    previewHash = preview.details?.previewHash as string;
    const details = preview.details as
      | { expectedQualifierCount?: number }
      | undefined;
    const rule = preview.rule as { k?: number } | undefined;
    const k = (details?.expectedQualifierCount ?? rule?.k ?? 0) as number;
    if (!k) {
      throw new Error(
        `closeStage: cannot determine k from 409 preview: ${JSON.stringify(preview)}`,
      );
    }
    const ranking = (preview.ranking ?? []) as Array<{
      playerId?: string;
      teamId?: string;
      groupIndex?: number | null;
      withdrawn?: boolean;
      outsideGroups?: boolean;
    }>;
    const idOf = (r: { playerId?: string; teamId?: string }) => (r.playerId ?? r.teamId) as string;
    const perGroupRule = (preview.rule as { kind?: string } | undefined)?.kind === "TOP_K_PER_GROUP";
    if (perGroupRule && ranking.some((r) => r.groupIndex !== null && r.groupIndex !== undefined)) {
      // A per-group cut (a grouped round robin, a WAM of several groups since
      // c8cc92e5): the close wants the top k of EACH group (k = rule.k), not the
      // top k of the whole table (STAGE_INVALID_OVERRIDES otherwise). The
      // ranking lists each group's table in group-rank order.
      const perGroup = (preview.rule as { k?: number }).k ?? 0;
      const taken = new Map<number, number>();
      confirmedQualifierIds = [];
      for (const r of ranking) {
        if (r.groupIndex === null || r.groupIndex === undefined || r.withdrawn || r.outsideGroups) continue;
        const n = taken.get(r.groupIndex) ?? 0;
        if (n >= perGroup) continue;
        taken.set(r.groupIndex, n + 1);
        confirmedQualifierIds.push(idOf(r));
      }
    } else {
      confirmedQualifierIds = ranking.map(idOf).slice(0, k);
    }
    usedOverride = true;
  } else {
    throw new Error(
      `Qualifier preview failed: ${previewRes.status()} ${JSON.stringify(preview)}`,
    );
  }

  const closeRes = await request.post(
    `/api/tournaments/${tournamentId}/stages/${stageId}/close`,
    {
      data: {
        previewHash,
        ...(confirmedQualifierIds ? { confirmedQualifierIds } : {}),
        ...(opts.manualSeedOverrides
          ? { manualSeedOverrides: opts.manualSeedOverrides }
          : {}),
      },
    },
  );
  const closed = (await bodyOf(closeRes)) as Record<string, unknown>;
  if (closeRes.status() !== 200) {
    throw new Error(
      `Close stage failed: ${closeRes.status()} ${JSON.stringify(closed)}`,
    );
  }
  return {
    seeding: (closed.seeding ?? []) as StageSeeding[],
    qualifierIds: (closed.qualifierIds ?? []) as string[],
    slotsCreated: (closed.slotsCreated ?? 0) as number,
    usedOverride,
    closed,
  };
}

/**
 * Play `rounds` rounds of the active score stage (Swiss/RR), all games
 * decisive (white wins). Grouped RR returns every round from one POST — the
 * helper then just submits results round by round.
 */
export async function playScoreStageRounds(
  driver: TournamentDriver,
  tournamentId: string,
  rounds: number,
  startAtRound = 1,
): Promise<void> {
  let generated = 0;
  for (let round = startAtRound; round < startAtRound + rounds; round++) {
    if (generated < rounds) {
      const created = await driver.generateRound(tournamentId);
      // Grouped RR: one POST creates the whole stage schedule.
      generated += Array.isArray(created) ? created.length : 1;
    }
    const pairings = await driver.getPairings(tournamentId, round);
    await driver.submitResults(tournamentId, round, allWhiteWins(pairings));
  }
}

/**
 * Play a KO/placement stage to its decided end, then issue the one extra
 * POST /rounds that lets `completeDecidedBracketStage` flip the stage (and,
 * on the terminal stage, the tournament) to COMPLETED. Returns that final
 * response so specs can assert the 200 + message contract.
 */
export async function playBracketStageToCompletion(
  driver: TournamentDriver,
  request: APIRequestContext,
  tournamentId: string,
  bracketRounds: number,
): Promise<{ status: number; body: Record<string, unknown> }> {
  for (let i = 0; i < bracketRounds; i++) {
    const round = await driver.generateRound(tournamentId);
    const pairings = await driver.getPairings(tournamentId, round.roundNumber);
    await driver.submitResults(
      tournamentId,
      round.roundNumber,
      allWhiteWins(pairings),
    );
  }
  const completion = await request.post(`/api/tournaments/${tournamentId}/rounds`);
  return {
    status: completion.status(),
    body: (await bodyOf(completion)) as Record<string, unknown>,
  };
}
