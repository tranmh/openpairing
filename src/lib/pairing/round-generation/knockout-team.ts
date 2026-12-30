import { koGamesOfRound } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { GameResult, KoTiebreakStage } from "@/generated/prisma/client";
import { boardScoringResult } from "@/lib/pairing/team-score";
import {
  advanceTeams,
  aggregateTeamAcrossTiebreakChain,
  applyManualTeamResolutions,
  berlinCount,
  withdrawnTieWalkovers,
  buildTeamOpponentHistory,
  createThirdPlaceSlots,
  gamesForStage,
  generateTeamBracket,
  generateTeamKoRoundPairings,
  nextPowerOf2,
  nextTiebreakStage,
  resolveByes,
  seedTeams as seedKoTeams,
  teamTiebreakGames,
  teamUnplayedTiedSlots,
  type TeamTiebreakGame,
} from "@/lib/knockout";
import { teamBracketRounds, undecidedMatches } from "@/lib/knockout/bracket-ranking";
import { loadFieldedLineups } from "@/lib/league/lineup-load";
import { isLineupDivision, pendingLineupBoards } from "@/lib/league/lineup-mode";
import { buildMatchBoards, type LineupMember } from "@/lib/pairing/team-board-generator";
import { getTeamAverageRating } from "@/lib/team/sort";
import { blockAnswer, koTiedAnswer, refusalAnswer } from "./block-answer";
import { loadKoContinuationBlock } from "./ko-continuation";
import { loadKoTiebreakChain, type TeamChainRoundDb } from "./ko-chain";
import type { RoundGenerationContext } from "./context";
import type { KnockoutContext } from "./knockout";
import { planBracketDecided } from "./bracket-decided";
import { persistGeneratedRound } from "./persist-round";
import { bracketTeamByeMatch } from "./team-entrants";
import {
  makePlan,
  plannedMatch,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedTeamMatch,
  type PlanResult,
} from "./plan";

/**
 * ─── KNOCKOUT_TEAM ──────────────────────────────────
 *
 * Single-elimination only (DOUBLE_ELIMINATION + teams is refused by the
 * knockout entry point). Opens the bracket on the first stage round and
 * advances match winners + bye advancers on every later one.
 */
export async function planTeamKnockoutRound(
  ctx: RoundGenerationContext,
  koCtx: KnockoutContext,
): Promise<PlanResult> {
  const {
    id,
    tournament,
    activeStage,
    isMultiStage,
    nextRoundNumber,
  } = ctx;
  const { stageSeededSlots, isFirstKoRound } = koCtx;

  const teams = await db.team.findMany({
    where: { tournamentId: id },
    // MANUAL seeding = the arbiter's Team.startingRank order (it was DB row
    // order before); BY_RATING ties are broken by name in seedTeams.
    orderBy: { startingRank: "asc" },
    include: {
      members: { include: { player: { select: { active: true, ratingNational: true, ratingInternational: true, ratingNationalAtStart: true, ratingInternationalAtStart: true } } } },
    },
  });
  // A withdrawn team (Team.active = false) is not seeded into a new bracket,
  // like a withdrawn player, and is not paired again in a later round: its
  // opponent advances by a bye (altbach-day FINDING-07). An open match it is
  // already paired in stays; the arbiter scores it (a forfeit).
  const activeTeams = teams.filter((t) => t.active !== false);
  if (activeTeams.length < 2) {
    return refused(refusalAnswer(ctx, "minTwoTeamsRequired"));
  }

  // A team's lineup as the board builder sees it: withdrawn players
  // (Player.active = false) are never seated, the reserve moves up. A team
  // stays in the bracket regardless — a bracket slot cannot drop out here.
  const lineup = (t: (typeof teams)[number]): LineupMember[] =>
    t.members.map((m) => ({
      playerId: m.playerId,
      boardNumber: m.boardNumber,
      active: m.player.active,
    }));

  // Follow-up to Bug 6b (team KO): home/away balance on rematches.
  //
  // Team KO is single-elimination only — KNOCKOUT_TEAM +
  // DOUBLE_ELIMINATION is rejected by the entry point — so today the only
  // path to a team rematch is a 3rd-place / consolation round. We still
  // build the history map for symmetry with individual KO so that
  // any future bracket extension (or operator-injected rematch via
  // tiebreaks) inherits color-balance behavior automatically.
  //
  // The map is keyed by unordered team-ID pairs; values are home
  // counts. `generateTeamKoRoundPairings` treats the IDs opaquely
  // and balances home/away the same way `generateKoRoundPairings`
  // balances white/black. R1 has no priors → empty map → identical
  // to pre-fix slot-based behavior.
  const priorTeamKoPairings = await db.teamPairing.findMany({
    where: {
      // Multi-stage: only this bracket's own matches balance its
      // home/away. A qualification stage's matches are a different
      // competition — letting them decide a KO final's home team would be
      // a surprise, and for a single-stage tournament this is the same
      // query it always was.
      round: isMultiStage
        ? { tournamentId: id, stageId: activeStage.id }
        : { tournamentId: id },
      awayTeamId: { not: null },
    },
    select: { homeTeamId: true, awayTeamId: true },
  });
  const teamKoOpponentHistory = buildTeamOpponentHistory(priorTeamKoPairings);

  /** A bracket match with its boards (a match without an away team has none). */
  const matchRows = (
    matches: readonly { homeTeamId: string; awayTeamId: string | null; slotNumber: number; matchNumber: number }[],
  ): PlannedTeamMatch[] =>
    matches.map((match) => {
      const slot = { koBracketSlot: match.slotNumber, koMatchNumber: match.matchNumber };
      if (!match.awayTeamId) {
        // A bye (a walkover of a withdrawn opponent) scores like a round-1 bye.
        return bracketTeamByeMatch(match.homeTeamId, tournament, slot);
      }
      // A team short of boards keeps its slot; each board it cannot staff is
      // lost by forfeit (final review, finding 12).
      const homeTeam = teams.find((t) => t.id === match.homeTeamId)!;
      const awayTeam = teams.find((t) => t.id === match.awayTeamId)!;
      return plannedMatch(
        match.homeTeamId,
        match.awayTeamId,
        // League mode (a cup of the season): the two lineups build the boards.
        isLineupDivision(tournament) ? pendingLineupBoards() : buildMatchBoards(lineup(homeTeam), lineup(awayTeam), tournament),
        slot,
      );
    });

  if (isFirstKoRound) {
    // First round: seed teams and generate initial bracket
    const teamById = new Map(activeTeams.map((t) => [t.id, t]));
    const stageOrderedTeams = stageSeededSlots
      .map((slot) => (slot.teamId ? teamById.get(slot.teamId) : undefined))
      .filter((t): t is (typeof teams)[number] => t !== undefined);
    const stageSeeded = stageOrderedTeams.length > 0;
    const bracketTeams = stageSeeded ? stageOrderedTeams : activeTeams;
    if (bracketTeams.length < 2) {
      return refused(refusalAnswer(ctx, "minTwoTeamsRequired"));
    }

    const koTeams = bracketTeams.map((t, i) => ({
      teamId: t.id,
      avgRating: getTeamAverageRating(t.members, tournament.boardCount, tournament.sortingDisplay),
      seed: i + 1,
      name: t.name,
    }));

    // Stage-seeded: slot order is already the seed order, so it is passed
    // through untouched instead of through `koSeedingMethod` (RANDOM is
    // drawn here, so a preview shows the draw).
    const seeded = stageSeeded
      ? koTeams
      : seedKoTeams(koTeams, tournament.koSeedingMethod ?? "BY_RATING");
    const bracketSlots = generateTeamBracket(seeded);
    const { playableSlots, byeAdvancers } = resolveByes(bracketSlots);
    const teamRound = generateTeamKoRoundPairings(
      playableSlots,
      koGamesOfRound({ ...tournament, koTotalRounds: Math.max(1, Math.log2(bracketSlots.length)) }, { koRoundIndex: 0 }),
      teamKoOpponentHistory,
    );
    // Bracket size is fixed at R1: log2(nextPowerOf2(N)) rounds total.
    // Persisted so labels (Final/Semi/Quarter/Round of N) stay stable as
    // rounds get generated rather than recomputing from current count.
    // N is the BRACKET's field, which for a stage-seeded KO is the
    // qualifier count, not the tournament's whole team list.
    const koTotalRounds = Math.max(1, Math.log2(nextPowerOf2(bracketTeams.length)));

    // The matches with their boards, then the bye pairings (auto-advance).
    const matches = matchRows(teamRound.matches);
    for (const advancer of byeAdvancers) {
      matches.push(
        bracketTeamByeMatch(advancer.playerId!, tournament, { koBracketSlot: advancer.slotNumber, koMatchNumber: 1 }),
      );
    }
    return makePlan(
      "knockout-team",
      "first",
      nextRoundNumber,
      [plannedRound(nextRoundNumber, { koBracketType: "WINNER", koRoundIndex: 0 }, [], matches)],
      { koTotalRounds },
    );
  }

  // Subsequent rounds: advance winners + bye advancers from the previous
  // chain. The chain tail is the latest COMPLETED winner-bracket round; a
  // tiebreak sub-round (koTiebreakStage set) is walked back to its classical
  // round and the whole chain is aggregated (D3.5), as the individual
  // bracket does.
  const tail = (await db.round.findFirst({
    where: { tournamentId: id, status: "COMPLETED", koBracketType: "WINNER" },
    orderBy: { roundNumber: "desc" },
    include: {
      teamPairings: true,
    },
  })) as TeamChainRoundDb | null;
  if (!tail) {
    return refused(refusalAnswer(ctx, "noCompletedRoundToAdvance"));
  }
  // A classical tail is its own chain (a later tiebreak of it would be the
  // latest completed round): no further read.
  const { head: chainHead, chain } =
    tail.koTiebreakStage === null
      ? { head: tail, chain: [tail] }
      : await loadKoTiebreakChain<TeamChainRoundDb>(id, tail, { teamPairings: true });

  // Bye rows stay in the classical round; tiebreak sub-rounds hold only the
  // level slots.
  const byeTeamPairings = chainHead.teamPairings.filter(
    (tp) => tp.awayTeamId === null && tp.koBracketSlot !== null
  );

  // Multi-game team matches alternate home/away per game, and the DB returns
  // rows in unspecified order: each slot is anchored on game 1 of the
  // classical round, every game's score reattributed by who was home THAT
  // game, the tiebreak matches added.
  const matchResults = aggregateTeamAcrossTiebreakChain(chain);

  if (matchResults.length === 0 && byeTeamPairings.length === 0) {
    return refused(refusalAnswer(ctx, "noResultsToAdvance"));
  }

  const advancedTeam = advanceTeams(matchResults, {
    armageddon: tail.koTiebreakStage === "ARMAGEDDON",
  });

  if (tail.koManualResolutions) {
    applyManualTeamResolutions(advancedTeam, tail.koManualResolutions);
  }
  // A level match with a withdrawn team: the other team advances by walkover.
  const activeTeamIdSet = new Set(activeTeams.map((t) => t.id));
  applyManualTeamResolutions(
    advancedTeam,
    withdrawnTieWalkovers(
      advancedTeam.tiedMatches,
      (m) => ({ slotNumber: m.slotNumber, aId: m.homeTeamId, bId: m.awayTeamId }),
      (teamId) => !activeTeamIdSet.has(teamId),
    ),
  );

  if (advancedTeam.tiedMatches.length > 0) {
    return planTeamTiebreak(ctx, {
      tail,
      head: chainHead,
      tied: advancedTeam.tiedMatches,
      bracketType: "WINNER",
      tiebreakMatchRows: (games, head) => tiebreakRows(games, head),
    });
  }

  // Team matches made by hand: advance only from a layout the advancement
  // can read (KO_MANUAL_LAYOUT otherwise).
  const layout = await loadKoContinuationBlock({
    tournamentId: id,
    stageId: activeStage.id,
    team: true,
    doubleElim: false,
    koTotalRounds: tournament.koTotalRounds,
  });
  if (layout) return refused(blockAnswer(layout, id, ctx.t));

  // Merge match winners with bye advancers.
  // NOTE: use `winnersBySlot` (explicit slot attribution), never zip
  // `winners[i]` against `matchResults[i]` — manually resolved tied
  // matches are appended at the END of `winners`, which would shift
  // every later winner onto the wrong bracket slot.
  const allAdvancers: { teamId: string; originalSlot: number }[] = [];
  for (const bp of byeTeamPairings) {
    allAdvancers.push({ teamId: bp.homeTeamId, originalSlot: bp.koBracketSlot! });
  }
  for (const w of advancedTeam.winnersBySlot) {
    allAdvancers.push({
      teamId: w.winnerId,
      originalSlot: w.slotNumber,
    });
  }
  allAdvancers.sort((a, b) => a.originalSlot - b.originalSlot);

  // A withdrawn team's slot stays empty: the neighbour gets a bye (FINDING-07).
  const activeTeamIds = new Set(activeTeams.map((t) => t.id));
  const nextSlots = allAdvancers.map((a, i) => ({
    slotNumber: i + 1,
    playerId: activeTeamIds.has(a.teamId) ? a.teamId : null,
    seed: 0,
  }));

  // The semi-finals were just played and both their losers are still in:
  // with `koThirdPlaceMatch` they play a team match for third place (DSB TO
  // H-4.5.3: "Die im Halbfinale ausscheidenden Mannschaften spielen um den 3.
  // Platz"), not with a withdrawn semi-final loser: the other one is third.
  const { losers } = advancedTeam;
  const isSemiFinal = nextSlots.length === 2 && losers.length === 2;
  const needsThirdPlace =
    isSemiFinal && tournament.koThirdPlaceMatch && losers.every((l) => activeTeamIds.has(l));
  const thirdPlaceRows = (): PlannedTeamMatch[] =>
    matchRows(
      generateTeamKoRoundPairings(
        createThirdPlaceSlots(losers[0], losers[1]),
        koGamesOfRound(tournament, { koBracketType: "THIRD_PLACE" }),
        teamKoOpponentHistory,
      ).matches,
    );

  // Check if tournament should be completed (one team left that did not withdraw)
  if (nextSlots.filter((s) => s.playerId !== null).length <= 1) {
    // A finalist withdrew right after the semi-finals: no final, but the
    // third-place match is still played (D4.9) — once; after it the bracket
    // is decided.
    if (needsThirdPlace) {
      const thirdPlacePaired = await db.round.findFirst({
        where: { tournamentId: id, koBracketType: "THIRD_PLACE" },
        select: { id: true },
      });
      if (!thirdPlacePaired) {
        return makePlan("knockout-team", "advance", nextRoundNumber, [
          plannedRound(nextRoundNumber, { koBracketType: "THIRD_PLACE", koRoundIndex: 0 }, [], thirdPlaceRows()),
        ]);
      }
    }
    // A level third-place match is broken like any knockout match (its
    // tiebreak sub-round, or KO_MATCH_TIED under MANUAL) before the bracket
    // counts as decided.
    if (tournament.koThirdPlaceMatch) {
      const thirdPlace = await planTeamThirdPlaceTiebreak(ctx, activeTeamIds, tiebreakRows);
      if (thirdPlace) return thirdPlace;
    }
    // The bracket is decided: that always completes the STAGE, and completes the
    // TOURNAMENT only when this stage is the pipeline's last one — see
    // `completeDecidedBracketStage`.
    return planBracketDecided(ctx);
  }
  const teamRound = generateTeamKoRoundPairings(
    nextSlots,
    koGamesOfRound(tournament, { koRoundIndex: (tail.koRoundIndex ?? 0) + 1 }),
    teamKoOpponentHistory,
  );

  // Winner bracket next round, then the third-place match.
  const rounds = [
    plannedRound(
      nextRoundNumber,
      { koBracketType: "WINNER", koRoundIndex: (tail.koRoundIndex ?? 0) + 1 },
      [],
      matchRows(teamRound.matches),
    ),
  ];
  if (needsThirdPlace) {
    rounds.push(
      plannedRound(nextRoundNumber + 1, { koBracketType: "THIRD_PLACE", koRoundIndex: 0 }, [], thirdPlaceRows()),
    );
  }
  return makePlan("knockout-team", "advance", nextRoundNumber, rounds);

  /**
   * The team matches of a tiebreak sub-round, seated with the unchanged
   * lineups. A tiebreak sub-round has its own board count (`g.boards`).
   *
   * League mode (Phase 4 review finding m3): each team is seated with the
   * lineup it fielded in the tied match (the chain's classical round, `head`)
   * — the players of that lineup on their lineup boards (an Armageddon: the
   * team's highest staffed board) — not with its roster, whose board numbers
   * are the order of first fielding. A tiebreak sub-round takes no lineups of
   * its own (the lineup routes refuse it).
   */
  async function tiebreakRows(games: readonly TeamTiebreakGame[], head: TeamChainRoundDb): Promise<PlannedTeamMatch[]> {
    const league = isLineupDivision(tournament);
    const fielded = league ? await loadFieldedLineups(db, head.id) : null;
    return games.map((g) => {
      const homeTeam = teams.find((t) => t.id === g.homeTeamId)!;
      const awayTeam = teams.find((t) => t.id === g.awayTeamId)!;
      const boards = fielded
        ? buildMatchBoards(
            fielded.of(g.slotNumber, g.homeTeamId),
            fielded.of(g.slotNumber, g.awayTeamId),
            g.boards ?? tournament,
            { fixedBoards: g.boards === null },
          )
        : buildMatchBoards(lineup(homeTeam), lineup(awayTeam), g.boards ?? tournament);
      return plannedMatch(g.homeTeamId, g.awayTeamId, boards, { koBracketSlot: g.slotNumber, koMatchNumber: g.matchNumber });
    });
  }
}


/** A level team match as the generator holds it (side A = the classical game-1 home team). */
type TiedTeamMatch = { slotNumber: number; homeTeamId: string; awayTeamId: string };

/**
 * The tiebreak sub-round of the level team matches `tied` of a chain (D3.5):
 * the next stage of `koTiebreakPolicy` as team matches (`teamTiebreakGames`),
 * or KO_MATCH_TIED — under MANUAL, after the last stage, or when neither team
 * played a board in the chain's latest round (no tiebreak match then, D4.4).
 * The answer carries each match's Berlin count (DSB TO H-4.8) for the
 * resolver to show as a suggestion. The boards are read only here, so a
 * bracket without a level match reads what it always read.
 */
async function planTeamTiebreak(
  ctx: RoundGenerationContext,
  args: {
    tail: TeamChainRoundDb;
    head: TeamChainRoundDb;
    tied: readonly TiedTeamMatch[];
    bracketType: "WINNER" | "THIRD_PLACE";
    tiebreakMatchRows: (games: readonly TeamTiebreakGame[], head: TeamChainRoundDb) => Promise<PlannedTeamMatch[]>;
  },
): Promise<PlanResult> {
  const { tournament, nextRoundNumber } = ctx;
  const { tail, head, tied, bracketType } = args;
  const next = nextTiebreakStage(tail.koTiebreakStage as KoTiebreakStage | null, tournament.koTiebreakPolicy);
  // League mode (Phase 5 review m18): a board's official score is what the
  // match score counts, so the Berlin count of a level match counts it too
  // (`boardScoringResult`); only a league division can have one, so no other
  // tournament reads the column.
  const league = isLineupDivision(tournament);
  const boardRows = await db.boardPairing.findMany({
    where: { teamPairing: { roundId: { in: [...new Set([head.id, tail.id])] } } },
    select: { teamPairingId: true, boardNumber: true, result: true, blackPlayerId: true, whiteIsHome: true, ...(league ? { officialResult: true } : {}) },
  });
  const withBoards = (round: TeamChainRoundDb, scoring = false) =>
    round.teamPairings.map((tp) => ({
      ...tp,
      boardPairings: boardRows
        .filter((b) => b.teamPairingId === tp.id)
        .map((b) => (scoring ? { ...b, result: boardScoringResult(b as { result: GameResult; officialResult?: GameResult | null }) } : b)),
    }));
  const unplayed = teamUnplayedTiedSlots(
    tied.map((m) => m.slotNumber),
    withBoards(tail),
  );
  if (next === null || unplayed.size > 0) {
    const answered = next === null ? tied : tied.filter((m) => unplayed.has(m.slotNumber));
    const headMatches = withBoards(head, true);
    return refused(koTiedAnswer(ctx, {
      roundNumber: tail.roundNumber,
      tiedMatches: answered.map((m) => {
        const berlin = berlinCount(headMatches, m.slotNumber, m.homeTeamId, tournament.boardCount);
        return {
          slotNumber: m.slotNumber,
          // The game-1 home / away teams, the wire shape the resolver hydrates.
          whitePlayerId: m.homeTeamId,
          blackPlayerId: m.awayTeamId,
          berlin: { white: berlin.a, black: berlin.b },
        };
      }),
    }, { doubleForfeit: unplayed.size > 0 }));
  }
  const games = teamTiebreakGames(tied, next);
  return makePlan(
    "knockout-team",
    "tiebreak",
    nextRoundNumber,
    [
      plannedRound(
        nextRoundNumber,
        {
          koBracketType: bracketType,
          koRoundIndex: tail.koRoundIndex,
          koTiebreakStage: next,
          koParentRoundNumber: tail.roundNumber,
        },
        [],
        await args.tiebreakMatchRows(games, head),
      ),
    ],
    { stage: next, games: gamesForStage(next) },
  );
}

/**
 * The tiebreak sub-round of a level team third-place match (its chain
 * aggregated, the arbiter's picks applied), KO_MATCH_TIED, or null when the
 * third-place match is decided (or was never paired). A level third-place
 * match with a withdrawn team is decided by walkover.
 */
async function planTeamThirdPlaceTiebreak(
  ctx: RoundGenerationContext,
  activeIds: ReadonlySet<string>,
  tiebreakMatchRows: (games: readonly TeamTiebreakGame[], head: TeamChainRoundDb) => Promise<PlannedTeamMatch[]>,
): Promise<PlanResult | null> {
  const { id } = ctx;
  const head = (await db.round.findFirst({
    where: { tournamentId: id, status: "COMPLETED", koBracketType: "THIRD_PLACE", koTiebreakStage: null },
    orderBy: { roundNumber: "desc" },
    include: { teamPairings: true },
  })) as TeamChainRoundDb | null;
  if (!head) return null;
  const { chain } = await loadKoTiebreakChain<TeamChainRoundDb>(id, head, { teamPairings: true });
  const tail = chain[chain.length - 1];
  // The rule the stage engine's "bracket decided" reads too
  // (`singleEliminationEndUndecided`): the chain aggregated, a level
  // Armageddon to the away team, the arbiter's picks applied.
  const tied = undecidedMatches(teamBracketRounds(chain))
    .filter((m) => activeIds.has(m.a) && activeIds.has(m.b))
    .map((m) => ({ slotNumber: m.slot, homeTeamId: m.a, awayTeamId: m.b }));
  if (tied.length === 0) return null;
  return planTeamTiebreak(ctx, { tail, head, tied, bracketType: "THIRD_PLACE", tiebreakMatchRows });
}

/**
 * Write a team knockout plan: the opening round (with the bracket length),
 * the next round (with the third-place match when it is due), or a tiebreak
 * sub-round of level matches (D3.5).
 */
export async function persistTeamKnockoutRound(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const first = plan.variant === "first";
  const tiebreak = plan.variant === "tiebreak";

  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    // The first round writes the bracket length (and starts a tournament in
    // SETUP). Every round, the first and every later one, takes the Tournament
    // row at `markStageActive` (global lock order, src/lib/rounds/lock.ts): a
    // rounds DELETE of the round this one follows on meets this generation
    // there (src/lib/stages/stage-status.ts). Stage mirror: KO stages keep
    // `rounds = 0` (derived from the bracket — koTotalRounds lives on the
    // tournament), so only the status flips.
    tournamentStep: first
      ? { kind: "start", alsoSet: { koTotalRounds: plan.data.koTotalRounds as number } }
      : { kind: "none" },
    // A team withdrawn while the bracket was seeded (after the Tournament
    // row lock). Only the first round. A later round's plan reads
    // `Team.active` too (a withdrawn advancer leaves its slot empty, so its
    // neighbour advances by a walkover, FINDING-07), but nothing re-checks
    // it here.
    // Difference to verify (entropy round 2): no re-check on an advance —
    // reviewed, low risk, left as is on purpose: the window is the
    // milliseconds between the plan's read and this transaction, and a team
    // withdrawn in it ends like one withdrawn right after the pairing (its
    // match stands; the arbiter scores it).
    recheckWithdrawn: first ? "teams" : "none",
    // As the individual bracket. Team rounds have no Pairing rows, so the
    // notification mails nobody (notifyRoundPublished builds its mails from
    // `round.pairings` only). A tiebreak sub-round is never created
    // COMPLETED, so "open" publishes it as the individual one's "all" does.
    publish: "open",
    // Round 1 carries a forced unsorted start (the route's fallback then
    // writes nothing).
    audit: tiebreak
      ? {
          meta: { mode: "knockout-team-tiebreak", stage: plan.data.stage as string, gamesPerMatch: plan.data.games as number },
          startingOrder: false,
        }
      : { meta: { mode: "knockout-team" }, startingOrder: true },
  });
  const createdRounds = persisted.rounds;
  const createdRound = createdRounds[0];

  if (tiebreak) {
    return NextResponse.json(
      {
        id: createdRound.id,
        roundNumber: createdRound.roundNumber,
        status: createdRound.status,
        koBracketType: createdRound.koBracketType,
        koTiebreakStage: createdRound.koTiebreakStage,
        koParentRoundNumber: createdRound.koParentRoundNumber,
        tiebreakRoundCreated: true,
        stage: plan.data.stage,
        gamesPerMatch: plan.data.games,
      },
      { status: 201 },
    );
  }
  // The next round with the third-place match: both, as the individual bracket answers.
  if (createdRounds.length > 1) {
    return NextResponse.json(
      createdRounds.map((r) => ({
        id: r.id,
        roundNumber: r.roundNumber,
        status: r.status,
        koBracketType: r.koBracketType,
      })),
      { status: 201 },
    );
  }
  return NextResponse.json(
    { id: createdRound.id, roundNumber: createdRound.roundNumber, status: createdRound.status },
    { status: 201 }
  );
}
