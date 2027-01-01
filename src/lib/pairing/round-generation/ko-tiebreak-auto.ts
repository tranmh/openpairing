/**
 * Tiebreak games of an individual knockout made without a click
 * (docs/plans/knockout-live-tree.md): as soon as a match is level after its
 * regular games (or after a blitz / rapid stage), the next stage of the
 * tournament's tiebreak policy is added for this match alone — the other
 * matches of the round may still be under way. Tournaments with the policy
 * MANUAL are left alone.
 *
 * The games live where the generators put them: in the tiebreak sub-round of
 * that stage (`koTiebreakStage`, `koParentRoundNumber`), created for the first
 * level match and extended for the next one. The generation of the next
 * bracket round still waits until every round is COMPLETED, finds no level
 * match left and pairs it as before.
 *
 * A correction that makes a match decided again takes its unplayed tiebreak
 * games back.
 *
 * Runs after the commit of a result write and decides on the rows it reads
 * itself, so running it twice, or after every write, is harmless.
 */
import { db } from "@/lib/db";
import { logAudit, systemActor } from "@/lib/audit";
import type { KoTiebreakStage, Prisma } from "@/generated/prisma/client";
import { gamesForStage, nextTiebreakStage, unplayedTiedSlots } from "@/lib/knockout";
import { bracketMatchChains, individualBracketRounds } from "@/lib/knockout/bracket-ranking";
import { matchViews, type MatchView, type MatchViewRound } from "@/lib/knockout/match-view";
import { isBracketRound, loadStagePairingSystem } from "@/lib/results/round-system";
import { deleteTiebreakGames, extendTiebreakRound } from "@/lib/rounds/ko-tiebreak-rows";
import { previewActiveStage } from "@/lib/stages/ensure-stage";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import { plannedRound, type PlannedPairing } from "./plan";

/** What one match chain still needs, or has too much. Pure. */
export interface TiebreakChanges {
  /** Per missing stage: the round it hangs on, and the games to add. */
  add: { stage: KoTiebreakStage; parentRoundNumber: number; existingRoundNumber: number | null; rows: PlannedPairing[] }[];
  /** Unplayed tiebreak games of matches no longer level. */
  removePairingIds: string[];
}

export function planTiebreakChanges(
  chain: readonly MatchViewRound[],
  options: { policy: Parameters<typeof nextTiebreakStage>[1]; active: ReadonlySet<string> },
): TiebreakChanges {
  const [head] = chain;
  const removePairingIds: string[] = [];
  const add = new Map<string, TiebreakChanges["add"][number]>();
  if (!head) return { add: [], removePairingIds };

  // The match as it stood before each of its tiebreak stages: a stage may only
  // follow a level match.
  for (let depth = 1; depth < chain.length; depth++) {
    const before = new Map(matchViews(chain.slice(0, depth)).map((m) => [m.slot, m]));
    for (const g of chain[depth].games) {
      if (g.koBracketSlot === null || g.result !== "NOT_PLAYED") continue;
      const stagePlayed = chain[depth].games.some((o) => o.koBracketSlot === g.koBracketSlot && o.result !== "NOT_PLAYED");
      if (!stagePlayed && before.get(g.koBracketSlot)?.status !== "level") removePairingIds.push(g.id);
    }
  }

  const removed = new Set(removePairingIds);
  const kept = chain.map((r) => ({ ...r, games: r.games.filter((g) => !removed.has(g.id)) }));
  for (const m of matchViews(kept)) {
    if (m.status !== "level" || m.a === null || m.b === null) continue;
    if (!options.active.has(m.a.id) || !options.active.has(m.b.id)) continue;
    const lastRound = m.cells[m.cells.length - 1].roundNumber;
    const parent = kept.find((r) => r.roundNumber === lastRound)!;
    const stage = nextTiebreakStage(parent.koTiebreakStage as KoTiebreakStage | null, options.policy);
    // A double forfeit is no sporting tie: the arbiter decides (KO_MATCH_TIED).
    if (stage === null || isUnplayed(parent, m)) continue;
    const existing = kept.find((r) => r.koTiebreakStage === stage && r.koParentRoundNumber === parent.roundNumber);
    const key = `${parent.roundNumber}:${stage}`;
    const entry = add.get(key) ?? {
      stage,
      parentRoundNumber: parent.roundNumber,
      existingRoundNumber: existing?.roundNumber ?? null,
      rows: [],
    };
    entry.rows.push(...tiebreakRows(m, stage));
    add.set(key, entry);
  }
  return { add: [...add.values()], removePairingIds };
}

function isUnplayed(round: MatchViewRound, m: MatchView): boolean {
  return unplayedTiedSlots([m.slot], round.games.map((g) => ({ koBracketSlot: g.koBracketSlot, blackPlayerId: g.black?.id ?? null, result: g.result }))).size > 0;
}

/**
 * The games of a stage, on the match's own board. Two games: White of the
 * match's game 1 starts. The Armageddon: White of game 1 has Black (and the
 * draw odds) — a starting value; the arbiter sets the colours before the game
 * (the swap-colors route).
 */
function tiebreakRows(m: MatchView, stage: KoTiebreakStage): PlannedPairing[] {
  const games = gamesForStage(stage);
  return Array.from({ length: games }, (_, i) => {
    const aIsWhite = stage !== "ARMAGEDDON" && i % 2 === 0;
    return {
      boardNumber: m.board ?? 1,
      whitePlayerId: (aIsWhite ? m.a : m.b)!.id,
      blackPlayerId: (aIsWhite ? m.b : m.a)!.id,
      result: "NOT_PLAYED" as const,
      koBracketSlot: m.slot,
      koMatchNumber: i + 1,
    };
  });
}

const PLAYER = { select: { id: true, name: true, startingRank: true } } as const;

const ROUND_SELECT = {
  id: true,
  roundNumber: true,
  status: true,
  koBracketType: true,
  koRoundIndex: true,
  koTiebreakStage: true,
  koParentRoundNumber: true,
  koManualResolutions: true,
  pairings: {
    orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }, { id: "asc" }],
    select: { id: true, boardNumber: true, result: true, koBracketSlot: true, koMatchNumber: true, gameFormat: true, gameTimeControl: true, gameWeight: true, whitePlayer: PLAYER, blackPlayer: PLAYER },
  },
} as const satisfies Prisma.RoundSelect;

type LoadedRound = Prisma.RoundGetPayload<{ select: typeof ROUND_SELECT }>;

export function toMatchViewRound({ pairings, ...round }: LoadedRound): MatchViewRound & { id: string } {
  const side = (p: LoadedRound["pairings"][number]["blackPlayer"]) => p && { id: p.id, name: p.name, seed: p.startingRank };
  return {
    ...round,
    games: pairings.map((p) => ({
      id: p.id,
      boardNumber: p.boardNumber,
      result: p.result,
      koBracketSlot: p.koBracketSlot,
      koMatchNumber: p.koMatchNumber,
      gameFormat: p.gameFormat,
      gameTimeControl: p.gameTimeControl,
      gameWeight: p.gameWeight,
      white: side(p.whitePlayer),
      black: side(p.blackPlayer),
    })),
  };
}

/**
 * After a result write of round `roundNumber`: add or take back the tiebreak
 * games of its match chain. Not a bracket round of players, a tournament with
 * the policy MANUAL: nothing. Never throws for a lost race (another write did
 * the same work); the result itself is already stored.
 */
export async function syncKoTiebreaks(tournamentId: string, roundNumber: number): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await syncOnce(tournamentId, roundNumber);
      return;
    } catch (err) {
      if (attempt === 2) console.error(`[ko-tiebreak] ${tournamentId} round ${roundNumber}:`, err);
    }
  }
}

async function syncOnce(tournamentId: string, roundNumber: number): Promise<void> {
  const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament || isTeamSystem(tournament.type) || tournament.koTiebreakPolicy === "MANUAL") return;
  const round = await db.round.findUnique({ where: { tournamentId_roundNumber: { tournamentId, roundNumber } } });
  if (!round) return;
  const stagePairingSystem = await loadStagePairingSystem(db, round);
  // A placement bracket keeps its own tiebreak rule (stages/placement.ts).
  if (isSystem(stagePairingSystem ?? "", "PLACEMENT_BRACKET") || round.koBracketType === "PLACEMENT") return;
  if (!isBracketRound({ ...round, stagePairingSystem }, tournament.type)) return;

  const [rounds, players] = await Promise.all([
    db.round.findMany({
      where: { tournamentId, ...(round.stageId ? { stageId: round.stageId } : {}), status: { not: "PENDING" } },
      orderBy: { roundNumber: "asc" },
      select: ROUND_SELECT,
    }),
    db.player.findMany({ where: { tournamentId }, select: { id: true, active: true } }),
  ]);
  const byNumber = new Map(rounds.map((r) => [r.roundNumber, toMatchViewRound(r)]));
  const numbers = bracketMatchChains(individualBracketRounds(rounds.map((r) => ({ ...r, pairings: [] }))))
    .find((chain) => chain.some((r) => r.roundNumber === roundNumber))
    ?.map((r) => r.roundNumber);
  if (!numbers) return;
  const chain = numbers.map((n) => byNumber.get(n)!);
  const changes = planTiebreakChanges(chain, {
    policy: tournament.koTiebreakPolicy,
    active: new Set(players.filter((p) => p.active).map((p) => p.id)),
  });

  if (changes.removePairingIds.length > 0) {
    await deleteTiebreakGames(tournamentId, chain.slice(1).map((r) => r.id), changes.removePairingIds);
  }
  for (const add of changes.add) {
    const existing = add.existingRoundNumber === null ? null : byNumber.get(add.existingRoundNumber)!;
    if (existing) {
      await extendTiebreakRound(tournament, existing.id, add.rows);
      continue;
    }
    const last = await db.round.findFirst({
      where: { tournamentId, status: { not: "PENDING" } },
      orderBy: { roundNumber: "desc" },
      select: { id: true, roundNumber: true },
    });
    const { stage: activeStage } = await previewActiveStage(tournament);
    if (!last || (round.stageId !== null && activeStage.id !== round.stageId)) return;
    const nextRoundNumber = last.roundNumber + 1;
    // Only what `persistGeneratedRound` reads of a generation's context: no
    // request behind it, so no acknowledgements and no starting order.
    const ctx = {
      id: tournamentId,
      tournament,
      activeStage,
      nextRoundNumber,
      predecessorRoundId: last.id,
      participantIds: null,
      withdrawnParticipantIds: players.filter((p) => !p.active).map((p) => p.id),
      withdrawnTeamIds: null,
      acceptedOverrides: [],
      startingOrderOverride: null,
    } as unknown as RoundGenerationContext;
    const head = chain[0];
    await persistGeneratedRound(
      ctx,
      [
        plannedRound(
          nextRoundNumber,
          {
            koBracketType: head.koBracketType ?? "WINNER",
            koRoundIndex: head.koRoundIndex,
            koTiebreakStage: add.stage,
            koParentRoundNumber: add.parentRoundNumber,
          },
          add.rows,
        ),
      ],
      {
        placeholder: { kind: "discardLeftover" },
        tournamentStep: { kind: "none" },
        recheckWithdrawn: "none",
        publish: "all",
        // Nobody clicked: logged below as the system's.
        audit: "none",
      },
    );
    await logAudit({
      tournamentId,
      actor: systemActor("knockout-tiebreak"),
      type: "ROUND_GENERATED",
      entity: { type: "round", id: String(nextRoundNumber) },
      meta: { roundNumber: nextRoundNumber, mode: "knockout-tiebreak-auto", stage: add.stage },
    });
  }
}
