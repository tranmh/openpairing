import { RoundPhaseNote } from "@/components/round-phases/phase-ranges";
import { MyRound } from "@/components/player-reports/my-round";
import { PlayerName } from "@/components/pairing/player-card";
import { ExpectedStageField } from "@/components/follow-up/stage-outlook";
import { compareWamGroupNames } from "@/lib/wam/group-order";
import type { Metadata } from "next";
import { WamGroupBar } from "@/components/wam/group-bar";
import { groupWamPlayers } from "@/lib/wam/group-order";
import { hrefWithGroup } from "@/lib/wam/group-href";
import type { Prisma } from "@/generated/prisma/client";
import { groupViewOf, loadWamGroupView } from "@/lib/wam/group-view";
import { loadGroupLetters } from "@/lib/swiss-groups/round";
import Link from "next/link";
import { db } from "@/lib/db";
import { lineupNamesPublicFor, type LineupDivisionRow } from "@/lib/league/public-lineup-players";
import { loadPublicResultView } from "@/lib/league/report-display-load";
import { kioskTeamMatch } from "@/lib/kiosk/report-marks";
import { formatPairingResult, formatResult } from "@/lib/reports/format";
import { isTeamContext, isSystem } from "@/lib/tournament-types";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { loadChromeData } from "@/lib/public/chrome-data";
import { PublicTournamentChrome } from "@/components/public/public-tournament-chrome";
import { RoundChips } from "@/components/board-grid/round-chips";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";
import { fideFlavor, type FideFlavor } from "@/lib/public/fide-flavor";
import { scoresGoingIntoRound, formatPoints } from "@/lib/public/pairing-points";
import { resolveChess960Sp } from "@/lib/chess960";
import { Chess960PositionBlock, Chess960SpChip } from "@/components/chess960/position-block";
import { KoMatchList, type KoRoundGroup } from "@/components/pairing/ko-match-list";
import { PageRefresher } from "@/components/public/page-refresher";
import { buildKoRoundLabel } from "@/lib/knockout";
import { parallelBracketRound } from "@/lib/knockout/parallel-rounds";
import { loadPublicBracket } from "@/lib/knockout/load-public-bracket";
import type { MatchView } from "@/lib/knockout/match-view";
import { loadBiddingGames, type BiddingGame } from "@/lib/knockout/armageddon-bids";
import { BidOutcomeText } from "@/components/pairing/armageddon-bids";
import { ArmageddonBidSection } from "@/components/public/armageddon-bid-section";
import { encounterConfigOfRound, type EncounterConfig } from "@/lib/encounter/config";
import { encounterMatchView } from "@/lib/encounter/match-view";
import { LiveGameBadge } from "@/components/public/live-game-badge";
import { StageTabs } from "@/components/tournament/stage-tabs";
// Server-safe: `stage-tabs.tsx` is a client module and its exports cannot be
// CALLED from a Server Component (only rendered).
import { buildStageTabs, stageTabHref } from "@/lib/stages/stage-tabs-model";
import {
  loadPublicStagePipeline,
  resolveStageView,
} from "@/lib/stages/public-surface";
import { stageRoundLabel } from "@/lib/stages/round-label";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { loadMatchFacts } from "@/lib/league/match-facts-load";
import { hasShownFacts, matchFactsJson } from "@/lib/league/match-facts";
import { loadIsLeagueDivision } from "@/lib/league/played-matches-load";
import { isStruckMatch, loadStruckTeamsOf } from "@/lib/league/struck-matches";
import { MatchFactsLine } from "@/components/league/match-facts/match-facts-line";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams?: Promise<{ round?: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const sp = (await searchParams) ?? {};
  const t = await getTranslations("pageTitle");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};

  const qualifiers: string[] = [];
  if (sp.round) qualifiers.push(t("round", { n: sp.round }));

  return {
    title: buildPageTitle({
      page: t("pairings"),
      qualifiers,
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function PublicPairingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams: Promise<{ round?: string; stage?: string; group?: string }>;
}) {
  const { slugOrId } = await params;
  const { round: roundParam, stage: stageParam, group: groupParam } = await searchParams;

  const chrome = await loadChromeData(slugOrId);
  const { tournament, basePath } = chrome;
  const pairingsPath = `${basePath}/pairings`;
  const tpa = await getTranslations("pairing");
  const tc = await getTranslations("common");
  const tfx = await getTranslations("fixtures");
  const tCount = await getTranslations("count");
  // Root-scoped: a stage round label resolves `stages.roundLabel.*` for score
  // rounds and `knockout.roundLabel.*` for bracket rounds.
  const tRoot = await getTranslations();

  // Multi-stage pipeline (docs/plans/multi-stage-pipeline.md §Public/kiosk). One
  // `stage.findMany` that short-circuits to `multiStage: false` for every classic
  // tournament — no tab strip, no stage names, DOM unchanged.
  const pipeline = await loadPublicStagePipeline(tournament.id);
  const stageView = resolveStageView(pipeline, stageParam, { allowFinal: false });
  const selectedStage = stageView.view === "stage" ? stageView.stage : null;
  // `?round=` is deliberately NOT carried over (M8): round numbering is
  // continuous across a pipeline, so the qualifier's round 5 does not exist in
  // the final and the tab would land on an empty board list.
  const stageTabs = pipeline.multiStage
    ? buildStageTabs({
        stages: pipeline.stages,
        hrefFor: (key) => stageTabHref({ path: pairingsPath, stageKey: key }),
      })
    : [];

  const rounds = await db.round.findMany({
    where: {
      tournamentId: tournament.id,
      ...(selectedStage ? { stageId: selectedStage.id } : {}),
    },
    orderBy: { roundNumber: "asc" },
    select: {
      id: true,
      roundNumber: true,
      status: true,
      chess960Sp: true,
      koBracketType: true,
      koRoundIndex: true,
      koTiebreakStage: true,
      pairingSystem: true,
    },
  });

  const pairedRounds = rounds.filter(
    (r) => r.status === "PAIRED" || r.status === "IN_PROGRESS" || r.status === "COMPLETED"
  );

  if (pairedRounds.length === 0) {
    return (
      <>
        <PublicTournamentChrome
          activeTab="pairings"
          basePath={basePath}
          tournament={tournament}
          currentRound={chrome.currentRound}

          roundsPlayed={chrome.roundsPlayed}
          event={chrome.event}
          editHref={chrome.editHref}
          playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
        />
        <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
          <h2 className="bg-h2" style={{ marginBottom: 14 }}>
            {tpa("pairingsAndResults")}
          </h2>
          {stageTabs.length > 0 && (
            <StageTabs
              items={stageTabs}
              activeKey={selectedStage?.id ?? null}
              data-testid="stage-pairings-tabs"
            />
          )}
          <div className="bg-empty">
            <h3>{tpa("noPairings")}</h3>
          </div>
          <div style={{ marginTop: 20 }}>
            <ExpectedStageField tournamentId={tournament.id} surface="public" />
          </div>
        </div>
      </>
    );
  }

  const completedRounds = pairedRounds.filter((r) => r.status === "COMPLETED");
  const defaultRound = completedRounds.length > 0
    ? completedRounds[completedRounds.length - 1].roundNumber
    : pairedRounds[pairedRounds.length - 1].roundNumber;

  const selectedRound = roundParam ? parseInt(roundParam, 10) : defaultRound;

  const selectedRoundRecord = rounds.find((r) => r.roundNumber === selectedRound);
  // A knockout round of players shows as the director sees it: a block per
  // match, a round and its tiebreaks together. Empty: any other round.
  const koRounds =
    selectedRoundRecord?.koBracketType && !isTeamContext(tournament, selectedStage)
      ? await loadKoRounds(tournament.id, selectedStage?.id)
      : [];
  // Without a round asked for: the newest, where results come in.
  const asked = koRounds.find((r) => r.roundNumbers.includes(selectedRound)) ?? null;
  const koRound = roundParam ? asked : (koRounds[koRounds.length - 1] ?? null);
  const playedThrough = completedRounds.length;

  // "Runde 5 (Vorrunde)" / "Viertelfinale" / "Stichkampf" instead of a bare global
  // number, which in a pipeline cannot be told apart from another stage's round.
  const roundHeading = selectedRoundRecord
    ? stageRoundLabel(
        {
          round: selectedRoundRecord,
          stage: selectedStage
            ? {
                name: selectedStage.name,
                pairingSystem: selectedStage.pairingSystem,
                isPlayoff: selectedStage.isPlayoff,
              }
            : null,
          multiStage: pipeline.multiStage,
          totalRounds: tournament.koTotalRounds ?? undefined,
          stageRoundNumbers: selectedStage?.pairedRoundNumbers,
        },
        tRoot,
      )
    : null;

  // In a pipeline the STAGE decides whether the round holds team matches or
  // individual boards: `tournament.type` is pinned to stage 0's system, so a
  // `SWISS_TEAM → KNOCKOUT_TEAM` pipeline would be right by luck and a
  // `SWISS → KNOCKOUT` one would still ask the wrong table for a bracket stage.
  const stageIsTeam = isTeamContext(tournament, selectedStage);
  const leagueDivision = await loadIsLeagueDivision(tournament);
  const stageIsWam = selectedStage
    ? isSystem(selectedStage.pairingSystem, "WAM")
    : isSystem(tournament.type, "WAM");

  const letters = selectedStage || stageIsTeam ? null : await loadGroupLetters(tournament);
  const wamView = letters ? groupViewOf(letters.groups, groupParam) : stageIsWam ? await loadWamGroupView(tournament.id, groupParam) : null;
  const inGroup = wamView?.selected ? (letters ? { whitePlayerId: { in: Object.keys(letters.of).filter((p) => letters.of[p] === wamView.selected) } } : { whitePlayer: { group: wamView.selected } }) : {};

  const wamList = koRound && wamView ? await loadGroupMatches(tournament.id, koRound.matches, wamView.selected) : null;

  let boardCount = 0;
  if (selectedRoundRecord) {
    boardCount = stageIsTeam
      ? await db.teamPairing.count({ where: { roundId: selectedRoundRecord.id } })
      : await db.pairing.count({ where: { roundId: selectedRoundRecord.id, ...inGroup } });
  }

  return (
    <>
      <PublicTournamentChrome
        activeTab="pairings"
        basePath={basePath}
        tournament={tournament}
        currentRound={chrome.currentRound}

        roundsPlayed={chrome.roundsPlayed}
        event={chrome.event}
        editHref={chrome.editHref}
        playerCount={chrome.playerCount}
        hasBroadcastGames={chrome.hasBroadcastGames}
      />
      <div className="mx-auto max-w-6xl" style={{ padding: "24px 32px" }}>
        {tournament.status !== "COMPLETED" && <MyRound slugOrId={tournament.publicSlug ?? tournament.id} />}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            marginBottom: 14,
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <h2 className="bg-h2">
            {tpa("pairingsAndResults")}{" "}
            <span className="count">
              {koRound ? (
                <>{koRound.label}</>
              ) : pipeline.multiStage && roundHeading ? (
                <>{roundHeading}</>
              ) : (
                <>
                  {tc("round")} {selectedRound}
                </>
              )}{" "}
              · {koRound ? tCount("matches", { count: (wamList ?? koRound).matches.length }) : tCount(stageIsTeam ? "matches" : "boards", { count: boardCount })}
            </span>
          </h2>
          {/* Team leagues, Phase 3: every match with its date and venue, per team with a calendar. */}
          {stageIsTeam && leagueDivision && (
            <Link href={`${basePath}/fixtures`} className="text-sm hover:underline print:hidden" data-testid="fixtures-link">
              {tfx("title")}
            </Link>
          )}
        </div>

        {stageTabs.length > 0 && (
          <StageTabs
            items={stageTabs}
            activeKey={selectedStage?.id ?? null}
            data-testid="stage-pairings-tabs"
          />
        )}

        {wamView && <WamGroupBar view={wamView} />}

        <div className="print:hidden" data-testid="round-selector" style={{ marginBottom: 18 }}>
          {koRound ? (
            <nav aria-label={tc("round")} style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {koRounds.map((r) => (
                <Link
                  key={r.roundNumbers[0]}
                  href={selectedStage ? `${pairingsPath}?stage=${selectedStage.id}&round=${r.roundNumbers[0]}` : `${pairingsPath}?round=${r.roundNumbers[0]}`}
                  className={r === koRound ? "bg-btn acc sm" : "bg-btn ghost sm"}
                  aria-current={r === koRound ? "page" : undefined}
                >
                  {r.label}
                </Link>
              ))}
            </nav>
          ) : (
          <RoundChips
            total={tournament.rounds}
            played={playedThrough}
            current={selectedRound}
            hrefFor={(r) =>
              hrefWithGroup(selectedStage ? `${pairingsPath}?stage=${selectedStage.id}&round=${r}` : `${pairingsPath}?round=${r}`, wamView?.selected)
            }
            {...(selectedStage
              ? {
                  numbers: selectedStage.pairedRoundNumbers,
                  completed: selectedStage.completedRoundNumbers,
                }
              : {})}
          />
          )}
        </div>

        <RoundPhaseNote tournament={tournament} round={selectedRoundRecord} />

        {selectedRoundRecord && tournament.chess960 && tournament.chess960Mode !== "GAME" && (() => {
          const sp = resolveChess960Sp({ tournament, round: selectedRoundRecord });
          return sp !== null ? (
            <div style={{ marginBottom: 18 }}>
              <Chess960PositionBlock sp={sp} />
            </div>
          ) : null;
        })()}

        {!selectedRoundRecord ? (
          <div className="bg-empty">
            <h3>{tpa("noPairings")}</h3>
          </div>
        ) : koRound ? (
          <>
          <ArmageddonBidSection tournamentId={tournament.id} />
          <KoRoundBlocks
            tournamentId={tournament.id}
            matches={wamList?.matches ?? koRound.matches}
            groups={wamList?.groups ?? koRound.groups}
            showChess960Sp={tournament.chess960 && tournament.chess960Mode === "GAME"}
            gamesPath={`${basePath}/games`}
          />
          </>
        ) : stageIsTeam ? (
          <TeamPairingsTable
            tournamentId={tournament.id}
            division={tournament}
            leagueDivision={leagueDivision}
            roundId={selectedRoundRecord.id}
            showChess960Sp={tournament.chess960 && tournament.chess960Mode === "GAME"}
            gamesPath={`${basePath}/games?round=${selectedRound}`}
          />
        ) : stageIsWam || (letters && !encounterConfigOfRound(tournament, { ...selectedRoundRecord, stagePairingSystem: null })) ? (
          <WamPairingsTable
            where={inGroup}
            groupOf={letters?.of}
            roundId={selectedRoundRecord.id}
            tournamentId={tournament.id}
            showChess960Sp={tournament.chess960 && tournament.chess960Mode === "GAME"}
            gamesPath={`${basePath}/games?round=${selectedRound}`}
          />
        ) : (
          <IndividualPairingsTable
            roundId={selectedRoundRecord.id}
            tournamentId={tournament.id}
            round={selectedRound}
            flavor={fideFlavor(tournament)}
            showChess960Sp={tournament.chess960 && tournament.chess960Mode === "GAME"}
            gamesPath={`${basePath}/games?round=${selectedRound}`}
            encounter={encounterConfigOfRound(tournament, { ...selectedRoundRecord, stagePairingSystem: selectedStage?.pairingSystem })}
          />
        )}
      </div>
    </>
  );
}

/** The paired rounds of a bracket of players, in play order, each with its tiebreaks and its name. */
async function loadKoRounds(tournamentId: string, stageId?: string) {
  const [{ bracket }, tk] = await Promise.all([loadPublicBracket(tournamentId, stageId), getTranslations("knockout")]);
  const rounds = bracket.sections
    .flatMap((section) =>
      section.columns
        .filter((column) => column.roundNumbers.length > 0)
        .map((column) => ({
          kind: section.kind,
          koBracketType: column.koBracketType,
          koRoundIndex: column.koRoundIndex,
          roundNumbers: column.roundNumbers,
          matches: column.matches,
          label: buildKoRoundLabel(
            { koBracketType: column.koBracketType, koRoundIndex: column.koRoundIndex, koTiebreakStage: null },
            bracket.winnerRounds,
            tk,
            bracket.double,
          ),
          groups: undefined as KoRoundGroup[] | undefined,
        })),
    )
    .sort((x, y) => x.roundNumbers[0] - y.roundNumbers[0]);
  // Double elimination: the rounds of both brackets played at the same time are one list, each under its name.
  if (bracket.double) {
    return rounds.flatMap((r, i) => {
      const beside = parallelBracketRound(rounds, i, bracket.double!.splitStart);
      if (beside === null) return [r];
      if (r.kind === "LOSER") return [];
      return [{
        ...r,
        roundNumbers: [...r.roundNumbers, ...beside.roundNumbers],
        matches: [...r.matches, ...beside.matches],
        label: `${r.label} / ${beside.label}`,
        groups: [r, beside].map(({ label, matches }) => ({ label, first: matches[0]?.key })),
      }];
    });
  }
  // The match for third place is played with the final: one round, one list.
  const third = rounds.find((r) => r.kind === "THIRD_PLACE");
  const final = rounds.findLast((r) => r.kind === "WINNER" && r.matches.length === 1);
  if (!third || !final) return rounds;
  return rounds.flatMap((r) => {
    if (r === third) return [];
    if (r !== final) return [r];
    return [{ ...r, roundNumbers: [...r.roundNumbers, ...third.roundNumbers], matches: [...r.matches, ...third.matches], label: `${r.label} / ${third.label}` }];
  });
}

/** WAM groups with a knockout each: the matches by group, or those of the group on show. */
async function loadGroupMatches(tournamentId: string, matches: MatchView[], group: string | null) {
  const [tp, players] = await Promise.all([
    getTranslations("player"),
    db.player.findMany({ where: { tournamentId, ...(group ? { group } : { group: { not: null } }) }, select: { id: true, group: true } }),
  ]);
  const groups = groupWamPlayers(players).map((g) => ({ label: `${tp("group")} ${g.label}`, ids: new Set(g.members.map((m) => m.id)) }));
  const of = (m: MatchView, ids: ReadonlySet<string>) => [m.a?.id, m.b?.id].some((id) => id !== undefined && ids.has(id));
  return {
    matches: matches.filter((m) => groups.some((g) => of(m, g.ids))),
    groups: groups.map((g) => ({ label: g.label, first: matches.find((m) => of(m, g.ids))?.key })),
  };
}

/** A knockout round to look at only, kept current by itself. */
async function KoRoundBlocks({ tournamentId, matches, groups, showChess960Sp, gamesPath }: { tournamentId: string; matches: MatchView[]; groups?: KoRoundGroup[]; showChess960Sp: boolean; gamesPath: string }) {
  const tb = await getTranslations("broadcast");
  const cells = matches.flatMap((m) => m.cells);
  const ids = cells.map((c) => c.pairingId);
  const [bidding, games, positions] = await Promise.all([
    cells.some((c) => c.stage === "ARMAGEDDON") ? loadBiddingGames(tournamentId) : {},
    db.broadcastGame.findMany({ where: { pairingId: { in: ids } }, select: { id: true, status: true, pairingId: true } }),
    showChess960Sp ? db.pairing.findMany({ where: { id: { in: ids } }, select: { id: true, chess960Sp: true } }) : [],
  ]);
  const gameOf = new Map(games.map((g) => [g.pairingId, g]));
  const spOf = new Map(positions.map((p) => [p.id, p.chess960Sp]));
  const notes = Object.fromEntries(
    cells.flatMap((c) => {
      const game = gameOf.get(c.pairingId);
      const sp = spOf.get(c.pairingId) ?? null;
      const bids = (bidding as Record<string, BiddingGame>)[c.pairingId];
      if (!game && sp === null && !bids?.outcome) return [];
      return [[
        c.pairingId,
        <span key={c.pairingId}>
          {bids && <BidOutcomeText game={bids} />}
          {sp !== null && <Chess960SpChip sp={sp} />}
          {game && (
            <LiveGameBadge
              live={game.status === "LIVE"}
              href={`${gamesPath}?round=${c.roundNumber}&game=${game.id}`}
              liveLabel={tb("liveBadge")}
              gameLabel={tb("gameBadge")}
            />
          )}
        </span>,
      ]];
    }),
  );
  return (
    <div data-testid="pairings-table">
      <PageRefresher />
      <KoMatchList matches={matches} groups={groups} notes={notes} />
    </div>
  );
}

async function IndividualPairingsTable({
  roundId,
  tournamentId,
  round,
  flavor,
  showChess960Sp = false,
  gamesPath,
  encounter,
}: {
  roundId: string;
  tournamentId: string;
  round: number;
  flavor: FideFlavor;
  showChess960Sp?: boolean;
  gamesPath: string;
  /** Several games per pairing: shown as match blocks. */
  encounter: EncounterConfig | null;
}) {
  const pairings = await db.pairing.findMany({
    where: { roundId },
    orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
    include: {
      whitePlayer: { select: { id: true, name: true, ratingInternational: true, ratingNational: true } },
      blackPlayer: { select: { id: true, name: true, ratingInternational: true, ratingNational: true } },
    },
  });
  const tpa = await getTranslations("pairing");
  const tc = await getTranslations("common");
  const tT = await getTranslations("tournament");
  const tb = await getTranslations("broadcast");
  const ratingHeader = tT("ratingHeaderFide", { fideType: flavor });
  const gameByPairing = await broadcastGamesByLink(roundId, "pairing");
  // Score each player carries into this round (= standings after round N-1).
  const scores = await scoresGoingIntoRound(tournamentId, round);

  if (encounter) {
    const players = pairings.flatMap((p) => [p.whitePlayer, ...(p.blackPlayer ? [p.blackPlayer] : [])]);
    return (
      <div data-testid="pairings-table">
        <PageRefresher />
        <KoMatchList
          matches={pairings.map((p) => encounterMatchView(p, round, encounter))}
          nameNotes={Object.fromEntries(
            players.map((p) => [
              p.id,
              <span key={p.id} className="ko-block-rating">
                {p.ratingInternational || p.ratingNational || "—"}
                {scores.has(p.id) && <strong>· {formatPoints(scores.get(p.id)!)}</strong>}
              </span>,
            ]),
          )}
          boardNotes={Object.fromEntries(
            pairings.filter((p) => p.blackPlayerId).map((p) => {
              const game = gameByPairing.get(p.id);
              return [
                p.id,
                <span key={p.id} className="ko-block-tools">
                  {showChess960Sp && p.chess960Sp != null && <Chess960SpChip sp={p.chess960Sp} />}
                  {game && (
                    <LiveGameBadge
                      live={game.status === "LIVE"}
                      href={`${gamesPath}&game=${game.id}`}
                      liveLabel={tb("liveBadge")}
                      gameLabel={tb("gameBadge")}
                    />
                  )}
                </span>,
              ];
            }),
          )}
        />
      </div>
    );
  }

  return (
    <div
      style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
      data-testid="pairings-table"
    >
      <table className="bg-table bg-table-pairings cols-6">
        <thead>
          <tr>
            <th className="rank">{tpa("bd")}</th>
            <th>{tc("white")}</th>
            <th className="right">{ratingHeader}</th>
            <th className="center">{tc("result")}</th>
            <th className="right">{ratingHeader}</th>
            <th>{tc("black")}</th>
          </tr>
        </thead>
        <tbody>
          {pairings.map((p) => (
            <tr key={p.id}>
              <td className="num">
                <span
                  className="rank"
                  style={{
                    background: "var(--bg-accent)",
                    color: "var(--bg-inv)",
                    padding: "2px 6px",
                    display: "inline-block",
                    minWidth: 22,
                    textAlign: "center",
                  }}
                >
                  {p.boardNumber}
                </span>
                {showChess960Sp && p.blackPlayerId && p.chess960Sp != null && (
                  <span style={{ marginLeft: 6 }}>
                    <Chess960SpChip sp={p.chess960Sp} />
                  </span>
                )}
              </td>
              <td className="cell-white" data-label={tc("white")} style={{ fontWeight: 500 }}><PlayerName id={p.whitePlayer.id} name={p.whitePlayer.name} /></td>
              <td className="num right cell-wrat" style={{ color: "var(--bg-muted)" }}>
                {p.whitePlayer.ratingInternational ||
                  p.whitePlayer.ratingNational ||
                  "—"}
                {scores.has(p.whitePlayer.id) && (
                  <span className="cell-points" style={{ marginLeft: 6, fontWeight: 600, color: "var(--bg-ink)" }}>
                    · {formatPoints(scores.get(p.whitePlayer.id)!)}
                  </span>
                )}
              </td>
              <td className="num center cell-result" style={{ fontWeight: 600 }}>
                {p.blackPlayerId ? formatPairingResult(p) : tpa("bye").toUpperCase()}
                {gameByPairing.has(p.id) && (
                  <span style={{ marginLeft: 8 }}>
                    <LiveGameBadge
                      live={gameByPairing.get(p.id)!.status === "LIVE"}
                      href={`${gamesPath}&game=${gameByPairing.get(p.id)!.id}`}
                      liveLabel={tb("liveBadge")}
                      gameLabel={tb("gameBadge")}
                    />
                  </span>
                )}
              </td>
              <td className="num right cell-brat" style={{ color: "var(--bg-muted)" }}>
                {p.blackPlayer?.ratingInternational ||
                  p.blackPlayer?.ratingNational ||
                  "—"}
                {p.blackPlayer && scores.has(p.blackPlayer.id) && (
                  <span className="cell-points" style={{ marginLeft: 6, fontWeight: 600, color: "var(--bg-ink)" }}>
                    · {formatPoints(scores.get(p.blackPlayer.id)!)}
                  </span>
                )}
              </td>
              <td className="cell-black" data-label={tc("black")} style={{ fontWeight: 500 }}>{p.blackPlayer ? <PlayerName id={p.blackPlayer.id} name={p.blackPlayer.name} /> : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function WamPairingsTable({
  where,
  groupOf,
  roundId,
  showChess960Sp = false,
  gamesPath,
}: {
  /** The games of the group on show. */
  where: Prisma.PairingWhereInput;
  /** The group per player; absent: their `group` label (WAM). */
  groupOf?: Record<string, string>;
  roundId: string;
  tournamentId: string;
  showChess960Sp?: boolean;
  gamesPath: string;
}) {
  const pairings = await db.pairing.findMany({
    where: { roundId, ...where },
    orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
    include: {
      whitePlayer: { select: { id: true, name: true, group: true, ratingNational: true, ratingInternational: true } },
      blackPlayer: { select: { id: true, name: true, group: true, ratingNational: true, ratingInternational: true } },
    },
  });
  const tpa = await getTranslations("pairing");
  const tc = await getTranslations("common");
  const tb = await getTranslations("broadcast");
  const gameByPairing = await broadcastGamesByLink(roundId, "pairing");

  // Group pairings by white player's group
  const grouped = new Map<string, typeof pairings>();
  for (const p of pairings) {
    const group = (groupOf ? groupOf[p.whitePlayer.id] : p.whitePlayer.group) ?? "?";
    const list = grouped.get(group) ?? [];
    list.push(p);
    grouped.set(group, list);
  }
  const sortedGroups = Array.from(grouped.entries()).sort(([a], [b]) => compareWamGroupNames(a, b));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {sortedGroups.map(([groupName, groupPairings]) => (
        <div key={groupName}>
          <h3 className="bg-h3" style={{ marginBottom: 10 }}>
            {tc("group")} {groupName}
          </h3>
          <div
            style={{ border: "1px solid var(--bg-rule)", overflow: "auto" }}
            data-testid="pairings-table"
          >
            <table className="bg-table bg-table-pairings">
              <thead>
                <tr>
                  <th className="rank">{tpa("bd")}</th>
                  <th>{tc("white")}</th>
                  <th className="center">{tc("result")}</th>
                  <th>{tc("black")}</th>
                </tr>
              </thead>
              <tbody>
                {groupPairings.map((p) => (
                  <tr key={p.id}>
                    <td className="num">
                      <span className="rank">{p.boardNumber}</span>
                      {showChess960Sp && p.blackPlayerId && p.chess960Sp != null && (
                        <span style={{ marginLeft: 6 }}>
                          <Chess960SpChip sp={p.chess960Sp} />
                        </span>
                      )}
                    </td>
                    <td className="cell-white" data-label={tc("white")} style={{ fontWeight: 500 }}><PlayerName id={p.whitePlayer.id} name={p.whitePlayer.name} /></td>
                    <td className="num center cell-result" style={{ fontWeight: 600 }}>
                      {p.blackPlayerId ? formatPairingResult(p) : tpa("bye").toUpperCase()}
                      {gameByPairing.has(p.id) && (
                        <span style={{ marginLeft: 8 }}>
                          <LiveGameBadge
                            live={gameByPairing.get(p.id)!.status === "LIVE"}
                            href={`${gamesPath}&game=${gameByPairing.get(p.id)!.id}`}
                            liveLabel={tb("liveBadge")}
                            gameLabel={tb("gameBadge")}
                          />
                        </span>
                      )}
                    </td>
                    <td className="cell-black" data-label={tc("black")} style={{ fontWeight: 500 }}>{p.blackPlayer ? <PlayerName id={p.blackPlayer.id} name={p.blackPlayer.name} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

async function TeamPairingsTable({
  tournamentId,
  division,
  leagueDivision,
  roundId,
  showChess960Sp = false,
  gamesPath,
}: {
  tournamentId: string;
  /** The tournament row: a lineup division names its boards per the lineup rule (Phase 6 review M1). */
  division: LineupDivisionRow;
  /** A division of a league season: the match facts lines (Phase 3). */
  leagueDivision: boolean;
  roundId: string;
  showChess960Sp?: boolean;
  gamesPath: string;
}) {
  const tpa = await getTranslations("pairing");
  const tc = await getTranslations("common");
  const tb = await getTranslations("broadcast");
  const format = await getFormat();
  const gameByBoard = await broadcastGamesByLink(roundId, "boardPairing");
  // Team leagues, Phase 3: each match's date, venue and postponed marker — a
  // division of a league season only (review finding 12: nothing changes for
  // any other team tournament).
  const facts = leagueDivision ? await loadMatchFacts(tournamentId, { roundIds: [roundId] }) : null;

  const rawPairings = await db.teamPairing.findMany({
    where: { roundId },
    orderBy: TEAM_MATCH_ORDER,
    include: {
      homeTeam: { select: { name: true, active: true } },
      awayTeam: { select: { name: true, active: true } },
      boardPairings: {
        orderBy: { boardNumber: "asc" },
        include: {
          whitePlayer: { select: { id: true, name: true } },
          blackPlayer: { select: { id: true, name: true } },
        },
      },
    },
  });
  // League WTO port, phase 5 (SVW WTO § 8 (2)): a struck team's match is
  // shown struck (read only with a withdrawn team in the round).
  const struck = await loadStruckTeamsOf(db, tournamentId, rawPairings);
  // Team leagues, Phase 5 review M1 / m19: a captain's result the division
  // does not release before approval is shown open ("awaiting approval"),
  // one awaiting approval otherwise is marked "unconfirmed"; an official
  // score is marked.
  const view = await loadPublicResultView(tournamentId, rawPairings);
  const teamPairings = rawPairings.map((raw) => {
    const { match, marks } = kioskTeamMatch(raw, view);
    // Team leagues, Phase 6 review M1: a lineup division names the boards once its lineup rule allows.
    return {
      ...match,
      marks,
      named: lineupNamesPublicFor(division, match, marks.report === "held"),
      struck: isStruckMatch(raw, struck),
    };
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {teamPairings.map((tp) => (
        <div
          key={tp.id}
          style={{
            border: "1px solid var(--bg-rule)",
            background: "var(--bg-surface)",
          }}
          data-testid="pairings-table"
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr auto 1fr",
              background: "var(--bg-bg2)",
              padding: "12px 18px",
              fontWeight: 600,
              alignItems: "center",
            }}
          >
            <span>{tp.homeTeam.name}</span>
            <span style={{ fontFamily: "var(--bg-mono)", fontSize: "1.125rem" }}>
              {format.score(tp.homeScore)}
              {" — "}
              {tp.awayTeam
                ? format.score(tp.awayScore)
                : tpa("bye").toUpperCase()}
            </span>
            <span style={{ textAlign: "right" }}>
              {tp.awayTeam?.name ?? tpa("bye").toUpperCase()}
            </span>
          </div>
          {tp.struck && (
            <div style={{ padding: "4px 18px", fontSize: "0.75rem", color: "var(--bg-muted)" }} data-testid="match-struck">
              {tpa("matchStruck")}
            </div>
          )}
          {!tp.named && tp.boardPairings.length > 0 && (
            <div style={{ padding: "4px 18px", fontSize: "0.75rem", color: "var(--bg-muted)" }} data-testid="lineups-not-public">
              {tpa("lineupsNotPublic")}
            </div>
          )}
          {(tp.marks.report || tp.marks.official) && (
            <div style={{ padding: "4px 18px", fontSize: "0.75rem", color: "var(--bg-muted)" }} data-testid="match-report-mark">
              {tp.marks.report === "held" && tpa("resultAwaitingApproval")}
              {tp.marks.report === "unconfirmed" && tpa("resultUnconfirmed")}
              {tp.marks.report && tp.marks.official && " · "}
              {tp.marks.official && tpa("officialScoreNote")}
            </div>
          )}
          {(() => {
            // A league division only, and only what is known (review finding 12);
            // the club remark is published, the director's never (finding 8).
            const f = facts?.get(tp.id);
            const shown = f && tp.awayTeamId ? matchFactsJson(f, { remarks: "public" }) : null;
            return shown && hasShownFacts(shown) ? (
              <div style={{ padding: "6px 18px" }}>
                <MatchFactsLine facts={shown} />
              </div>
            ) : null;
          })()}
          {tp.boardPairings.length > 0 && (
            <table className="bg-table bg-table-pairings" style={{ fontSize: "0.8125rem" }}>
              <tbody>
                {tp.boardPairings.map((bp) => (
                  <tr key={bp.id}>
                    <td className="num" style={{ width: 50, color: "var(--bg-muted)" }}>
                      {bp.boardNumber}
                      {showChess960Sp && bp.blackPlayerId && bp.chess960Sp != null && (
                        <span style={{ marginLeft: 6 }}>
                          <Chess960SpChip sp={bp.chess960Sp} />
                        </span>
                      )}
                    </td>
                    <td className="cell-white" data-label={tc("white")}>{tp.named ? <PlayerName id={bp.whitePlayer.id} name={bp.whitePlayer.name} /> : "—"}</td>
                    <td className="num center cell-result" style={{ fontWeight: 600, width: 80 }}>
                      {/* A board without a black player in a match is lost by forfeit (its result); only a team bye says BYE. */}
                      {bp.blackPlayerId || tp.awayTeamId ? formatResult(bp.result) : tpa("bye").toUpperCase()}
                      {tp.marks.official && bp.officialResult && bp.officialResult !== bp.result && (
                        <span style={{ display: "block", fontSize: "0.6875rem", fontWeight: 400, color: "var(--bg-muted)" }} data-testid="board-official-score">
                          {tpa("officialScoreBoard", { result: formatResult(bp.officialResult) })}
                        </span>
                      )}
                      {gameByBoard.has(bp.id) && (
                        <span style={{ marginLeft: 8 }}>
                          <LiveGameBadge
                            live={gameByBoard.get(bp.id)!.status === "LIVE"}
                            href={`${gamesPath}&game=${gameByBoard.get(bp.id)!.id}`}
                            liveLabel={tb("liveBadge")}
                            gameLabel={tb("gameBadge")}
                          />
                        </span>
                      )}
                    </td>
                    <td className="cell-black" data-label={tc("black")} style={{ textAlign: "right" }}>{tp.named && bp.blackPlayer ? <PlayerName id={bp.blackPlayer.id} name={bp.blackPlayer.name} /> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </div>
  );
}

/** Matched broadcast games of a round, keyed by pairing/boardPairing id. */
async function broadcastGamesByLink(
  roundId: string,
  kind: "pairing" | "boardPairing",
): Promise<Map<string, { id: string; status: string }>> {
  const games = await db.broadcastGame.findMany({
    where: {
      roundId,
      ...(kind === "pairing" ? { pairingId: { not: null } } : { boardPairingId: { not: null } }),
    },
    select: { id: true, status: true, pairingId: true, boardPairingId: true },
  });
  return new Map(
    games.map((g) => [kind === "pairing" ? g.pairingId! : g.boardPairingId!, { id: g.id, status: g.status }]),
  );
}
