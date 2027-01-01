import { db } from "@/lib/db";
import {
  aggregateAcrossTiebreakChain,
  armageddonSlots,
  aggregateTeamAcrossTiebreakChain,
  resolveTiedResults,
  type KoMatchResult,
} from "@/lib/knockout";
import {
  checkKoContinuation,
  countLosses,
  summarizeChain,
  type KoChainSummary,
  type KoContinuationIssue,
} from "@/lib/knockout/manual-continuation";
import { lowerStarters } from "@/lib/knockout/split-start";
import type { BlockInstance } from "@/lib/blocks/response";

interface ChainRound {
  roundNumber: number;
  status: string;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    gameWeight?: number | null;
    isManual: boolean;
  }[];
  teamPairings: {
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    gameWeight?: number | null;
    isManual: boolean;
  }[];
}

/**
 * KO_MANUAL_LAYOUT for the next generation of a knockout bracket that contains
 * rows placed by hand (docs/plans/arbiter-flexibility.md, Phase 2), or null.
 *
 * Reads the stage's winner- and loser-bracket rounds, groups them into chains
 * (a classical round + its tiebreak sub-rounds), aggregates every completed
 * chain the way advancement does (manual tie resolutions included), and asks
 * `checkKoContinuation` whether the latest round(s) hold exactly the
 * participants still in the bracket. A bracket without any hand-placed row is
 * never judged (automatic brackets keep today's behaviour exactly).
 *
 * Shared by the KO generators (just before they advance) and the readiness
 * panel, so both say the same thing.
 */
export async function loadKoContinuationBlock(args: {
  tournamentId: string;
  stageId: string;
  team: boolean;
  doubleElim: boolean;
  koTotalRounds: number | null;
}): Promise<BlockInstance | null> {
  const { tournamentId, stageId, team, doubleElim } = args;
  const rounds = (await db.round.findMany({
    where: { tournamentId, stageId, koBracketType: { in: ["WINNER", "LOSER"] } },
    orderBy: { roundNumber: "asc" },
    select: {
      roundNumber: true,
      status: true,
      koBracketType: true,
      koRoundIndex: true,
      koTiebreakStage: true,
      koParentRoundNumber: true,
      koManualResolutions: true,
      pairings: {
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          result: true,
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          isManual: true,
        },
      },
      teamPairings: {
        select: {
          homeTeamId: true,
          awayTeamId: true,
          homeScore: true,
          awayScore: true,
          koBracketSlot: true,
          koMatchNumber: true,
          gameWeight: true,
          isManual: true,
        },
      },
    },
  })) as ChainRound[];

  const handPlaced = rounds.some((r) =>
    team ? r.teamPairings.some((tp) => tp.isManual) : r.pairings.some((p) => p.isManual),
  );
  if (!handPlaced) return null;

  const bracketParticipants = new Set<string>();
  for (const r of rounds) {
    if (team) {
      for (const tp of r.teamPairings) {
        bracketParticipants.add(tp.homeTeamId);
        if (tp.awayTeamId) bracketParticipants.add(tp.awayTeamId);
      }
    } else {
      for (const p of r.pairings) {
        bracketParticipants.add(p.whitePlayerId);
        if (p.blackPlayerId) bracketParticipants.add(p.blackPlayerId);
      }
    }
  }

  const chains = completedChains(rounds).map((chain) => ({ chain, summary: summarize(chain, team) }));
  const latestOf = (side: "WINNER" | "LOSER") =>
    chains
      .filter((c) => c.chain[0].koBracketType === side)
      .sort((a, b) => a.chain[a.chain.length - 1].roundNumber - b.chain[b.chain.length - 1].roundNumber)
      .at(-1) ?? null;
  const winner = latestOf("WINNER");
  if (!winner) return null;
  const loser = doubleElim ? latestOf("LOSER") : null;

  // A split start: who began in the loser bracket is out with the first loss.
  const starters = team
    ? new Set<string>()
    : lowerStarters(rounds.map((r) => ({ ...r, games: r.pairings.map((p) => ({ slot: null, matchNumber: null, a: p.whitePlayerId, b: p.blackPlayerId, aScore: 0, bScore: 0, open: 0 })) })));
  const losses = countLosses(chains.map((c) => c.summary));
  for (const id of starters) losses.set(id, (losses.get(id) ?? 0) + 1);

  const koTotalRounds = args.koTotalRounds ?? 0;
  const winnerConsumed =
    loser !== null && koTotalRounds > 0 && (loser.chain[0].koRoundIndex ?? 0) - (starters.size > 0 ? 1 : 0) >= koTotalRounds - 1;

  const activeIds = new Set(
    team
      ? (await db.team.findMany({ where: { tournamentId, active: true }, select: { id: true } })).map((t) => t.id)
      : (await db.player.findMany({ where: { tournamentId, active: true }, select: { id: true } })).map((p) => p.id),
  );

  const issue = checkKoContinuation({
    format: doubleElim ? "double" : "single",
    winner: winner.summary,
    loser: loser?.summary ?? null,
    winnerConsumed,
    losses,
    bracketParticipants,
    activeIds,
  });
  return issue ? koManualLayoutBlock(issue) : null;
}

/** The explained block of a continuation issue. */
export function koManualLayoutBlock(issue: KoContinuationIssue): BlockInstance {
  return {
    code: "KO_MANUAL_LAYOUT",
    error: { ns: "tournamentApi", key: "koManualLayoutNotAdvanceable", params: { roundNumber: issue.roundNumber } },
    params: {
      roundNumber: issue.roundNumber,
      kind: issue.kind,
      found: issue.kind === "slots" ? issue.found : 0,
      count: issue.kind === "slots" ? 0 : issue.participantIds.length,
    },
    extra: { layoutIssue: issue },
  };
}

/** Completed chains: every completed classical round with its completed tiebreak sub-rounds, in round order. */
function completedChains(rounds: readonly ChainRound[]): ChainRound[][] {
  const completed = rounds.filter((r) => r.status === "COMPLETED");
  const byNumber = new Map(completed.map((r) => [r.roundNumber, r]));
  const chains = new Map<number, ChainRound[]>();
  for (const r of completed) if (r.koTiebreakStage === null) chains.set(r.roundNumber, [r]);
  for (const r of completed) {
    if (r.koTiebreakStage === null) continue;
    let cursor: ChainRound | undefined = r;
    for (let depth = 0; cursor && cursor.koTiebreakStage !== null && depth < 8; depth++) {
      cursor = cursor.koParentRoundNumber !== null ? byNumber.get(cursor.koParentRoundNumber) : undefined;
    }
    if (cursor) chains.get(cursor.roundNumber)?.push(r);
  }
  return [...chains.values()].map((c) => c.sort((a, b) => a.roundNumber - b.roundNumber));
}

/**
 * A chain aggregated and decided as advancement does it (the team chain by
 * `aggregateTeamAcrossTiebreakChain`, the generator's own aggregation), manual
 * tie resolutions applied tail first, a level match of a chain ending in an
 * Armageddon to side B (`summarizeChain`'s `armageddon`, as the generators'
 * `advanceTeams` / `advancePlayers`).
 */
function summarize(chain: ChainRound[], team: boolean): KoChainSummary {
  const head = chain[0];
  let matches: KoMatchResult[];
  let headRows: { a: string; b: string | null; slot: number | null }[];
  if (team) {
    matches = aggregateTeamAcrossTiebreakChain(chain).map((m) => ({
      slotNumber: m.slotNumber,
      playerAId: m.homeTeamId,
      playerBId: m.awayTeamId,
      playerAScore: m.homeScore,
      playerBScore: m.awayScore,
    }));
    headRows = head.teamPairings.map((tp) => ({ a: tp.homeTeamId, b: tp.awayTeamId, slot: tp.koBracketSlot }));
  } else {
    matches = aggregateAcrossTiebreakChain(
      chain.map((r) => ({
        roundNumber: r.roundNumber,
        koTiebreakStage: r.koTiebreakStage,
        pairings: [...r.pairings].sort((a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1)),
      })),
    );
    headRows = head.pairings.map((p) => ({ a: p.whitePlayerId, b: p.blackPlayerId, slot: p.koBracketSlot }));
  }
  // A chain ending in an Armageddon: the Armageddon decides every match still
  // level, before any pick stored on it — the generators advance first and
  // apply the tail's picks only to the matches still tied, of which an
  // Armageddon leaves none.
  const armageddon = chain[chain.length - 1].koTiebreakStage === "ARMAGEDDON";
  for (let i = chain.length - (armageddon ? 2 : 1); i >= 0; i--) {
    matches = resolveTiedResults(matches, chain[i].koManualResolutions);
  }
  return summarizeChain(head.roundNumber, headRows, matches, { armageddon: team ? armageddon : armageddonSlots(chain) });
}
