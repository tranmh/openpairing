"use client";

import { Tag } from "@/components/board-grid/tag";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MatchFactsLine } from "@/components/league/match-facts/match-facts-line";
import type { MatchFactsJson } from "@/lib/league/match-facts";
import { Chess960SpChip } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { isLockingOnlineGame } from "@/lib/pairing/locked-games";
import { boardHasOfficialScore, matchResultMarks } from "@/lib/league/report-display";
import { DIRECTOR_VIEW } from "@/lib/league/match-decided";
import { ScoreBefore } from "./score-before";
import {
  RESULT_OPTIONS,
  RESULT_OPTIONS_AS_ITEMS,
} from "@/lib/pairing/result-display";
import { getDisplayRating, type Chess960Config, type TeamPairingData, type TeamRoundData } from "./pairing-types";
import {
  apiResultToHomeResult,
  boardSides,
  homeAwayResultLabel,
  homeResultToApiResult,
} from "./team-result-logic";
import { quickResultProps } from "./quick-results";
import { PlayerCardButton, PlayerName } from "./player-card";

/**
 * One team match of the round on show (TeamPairingsView): the teams, their
 * match points before the round and the match score, then one row per board,
 * read home–away (team-result-logic.ts). While the round is open and the
 * viewer may edit: the board's result, the board order (a player swap before
 * the board has a result) and the GAME-mode Chess960 override.
 */
export function TeamMatchCard({
  tp,
  idx,
  roundData,
  tournamentId,
  chess960,
  readOnly,
  sortingDisplay,
  currentTeamScores,
  handlePlayerSwap,
  handleBoardResultChange,
  refreshRound,
  facts = null,
  onEditFacts,
  onPostpone,
  onLineups,
  onReport,
  leagueLineups = false,
}: {
  tp: TeamPairingData;
  /** The match's position in the round (its "Match n" title). */
  idx: number;
  roundData: TeamRoundData;
  tournamentId: string;
  chess960: Chess960Config | null;
  readOnly: boolean;
  sortingDisplay: string;
  /** teamId → match points taken into the round. */
  currentTeamScores: Record<string, number>;
  handlePlayerSwap: (boardPairingId: string, side: "white" | "black", newPlayerId: string, teamPairingId: string) => void;
  handleBoardResultChange: (boardPairingId: string, result: string) => void;
  /** A board's starting position was changed: reload the round. */
  refreshRound: (roundNumber: number) => unknown;
  /**
   * The match's date, venue, postponed marker and remarks (team leagues,
   * Phase 3); null while not loaded. The edit / postpone buttons show only
   * with their handlers (never read-only).
   */
  facts?: MatchFactsJson | null;
  onEditFacts?: () => void;
  onPostpone?: () => void;
  /**
   * Team leagues, Phase 4: a division in league mode — the match's lineups
   * (its boards are built from them). Shown read-only too (the dialog
   * shows the lineups without editing).
   */
  onLineups?: () => void;
  /**
   * Team leagues, Phase 5: a division in league mode — the match report
   * (status, trail, approval, official score). Shown read-only too.
   */
  onReport?: () => void;
  /**
   * A division in league mode: the boards come from the lineups, so a board's
   * player is not changed here (the lineup dialog does it; review finding m2).
   */
  leagueLineups?: boolean;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const matchPointsLabel = t("matchPointsBeforeRound");
  // Team leagues, Phase 5 review M1 / m19: the director sees a captain's
  // result awaiting approval marked "unconfirmed", and an official score
  // marked (the boards as played do not add up to the match score).
  const marks = matchResultMarks(tp, DIRECTOR_VIEW);

  return (
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-base flex items-center justify-between">
          <span>
            {t("match", { index: idx + 1 })}:{" "}
            {tp.homeTeam.shortName || tp.homeTeam.name}
            <ScoreBefore score={currentTeamScores[tp.homeTeam.id]} label={matchPointsLabel} />
            {tp.awayTeam ? (
              <>
                {` vs ${tp.awayTeam.shortName || tp.awayTeam.name}`}
                <ScoreBefore score={currentTeamScores[tp.awayTeam.id]} label={matchPointsLabel} />
              </>
            ) : (
              " — BYE"
            )}
          </span>
          {marks.report || marks.official ? (
            <span className="flex items-center gap-2">
              {marks.report === "unconfirmed" && (
                <span data-testid="match-unconfirmed">
                  <Tag variant="warn">{t("resultUnconfirmed")}</Tag>
                </span>
              )}
              {marks.official && (
                <span data-testid="match-official-score">
                  <Tag variant="muted">{t("officialScore")}</Tag>
                </span>
              )}
              <span className="font-mono text-lg">
                {tp.homeScore} - {tp.awayScore}
              </span>
            </span>
          ) : (
            <span className="font-mono text-lg">
              {tp.homeScore} - {tp.awayScore}
            </span>
          )}
        </CardTitle>
        {facts && (
          <MatchFactsLine facts={facts}>
            {!readOnly && onEditFacts && (
              <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs print:hidden" onClick={onEditFacts} data-testid="match-facts-edit">
                {t("editMatchFacts")}
              </Button>
            )}
            {!readOnly && onPostpone && tp.awayTeam && (
              <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs print:hidden" onClick={onPostpone} data-testid="match-postpone">
                {t("postponeMatch")}
              </Button>
            )}
          </MatchFactsLine>
        )}
        {onLineups && tp.awayTeam && (
          <div className="flex flex-wrap items-center gap-2 text-xs print:hidden">
            {tp.boardPairings.length === 0 && (
              <span className="text-muted-foreground" data-testid="lineups-pending">
                {t("lineupsPending")}
              </span>
            )}
            <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onLineups} data-testid="match-lineups">
              {t("lineups")}
            </Button>
            {onReport && (
              <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={onReport} data-testid="match-report">
                {t("matchReport", { status: t(`reportStatus.${tp.reportStatus ?? "OPEN"}`) })}
                {tp.reportLate ? " ⏰" : ""}
              </Button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="px-4 pb-3 pt-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-muted-foreground">
              <th className="text-left py-1 w-10">{t("bd")}</th>
              <th className="text-left py-1">{tp.homeTeam.shortName || tc("home")}</th>
              <th className="text-center py-1 w-32">{tc("result")}</th>
              <th className="text-left py-1">{tp.awayTeam?.shortName || tc("away")}</th>
            </tr>
          </thead>
          <tbody>
            {tp.boardPairings.map((bp) => {
              const isBye = bp.blackPlayer === null;
              // Which player is home and which is away (team-result-logic.ts).
              const { isWhiteHome, homePlayer, awayPlayer } = boardSides(bp, tp);

              // Home-perspective result for display and Select value
              const homeResult = apiResultToHomeResult(bp.result, isWhiteHome);

              return (
                <tr key={bp.id} className="border-b last:border-0">
                  <td className="py-1.5 text-muted-foreground">
                    {bp.boardNumber}
                    {chess960?.mode === "GAME" && !isBye && bp.chess960Sp != null && (
                      <span className="ml-1.5 inline-flex items-center gap-1">
                        <Chess960SpChip sp={bp.chess960Sp} />
                        {roundData.status !== "COMPLETED" && !readOnly && (
                          <PositionOverrideDialog
                            tournamentId={tournamentId}
                            roundNumber={roundData.roundNumber}
                            boardPairingId={bp.id}
                            currentSp={bp.chess960Sp}
                            onUpdated={() => void refreshRound(roundData.roundNumber)}
                          />
                        )}
                      </span>
                    )}
                    {bp.broadcastGame?.status === "LIVE" && (
                      <span className="ml-1.5">
                        <Tag variant="live" dot>
                          LIVE
                        </Tag>
                      </span>
                    )}
                  </td>
                  <td className="py-1.5">
                    {!isBye &&
                      !readOnly &&
                      !leagueLineups &&
                      bp.result === "NOT_PLAYED" &&
                      !isLockingOnlineGame(bp.onlineGame) &&
                      roundData.status !== "COMPLETED" &&
                      tp.homeTeam.members &&
                      tp.homeTeam.members.length > 0 ? (
                        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <Select
                          value={homePlayer?.id ?? ""}
                          onValueChange={(val) => {
                            if (val !== null && homePlayer && val !== homePlayer.id) {
                              handlePlayerSwap(bp.id, isWhiteHome ? "white" : "black", val, tp.id);
                            }
                          }}
                        >
                          <SelectTrigger className="h-7 w-full text-xs text-left">
                            <SelectValue>
                              {homePlayer?.name} ({homePlayer ? getDisplayRating(homePlayer, sortingDisplay) : ""})
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {(tp.homeTeam.members ?? []).map((m) => (
                              <SelectItem key={m.player.id} value={m.player.id}>
                                {m.player.name} ({getDisplayRating(m.player, sortingDisplay)}) [Bd {m.boardNumber}]
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {homePlayer && <PlayerCardButton id={homePlayer.id} name={homePlayer.name} />}
                        </span>
                      ) : (
                        homePlayer ? (
                          <>
                            <PlayerName id={homePlayer.id} name={homePlayer.name} />{" "}
                            <span className="text-muted-foreground">
                              ({getDisplayRating(homePlayer, sortingDisplay)})
                            </span>
                          </>
                        ) : (
                          // A board the home team cannot staff (lost by forfeit).
                          <span className="text-muted-foreground">—</span>
                        )
                      )}
                  </td>
                  <td className="py-1.5 text-center">
                    {isBye ? (
                      <span className="text-muted-foreground">
                        {homeAwayResultLabel(bp.result, isWhiteHome)}
                      </span>
                    ) : roundData.status === "COMPLETED" || readOnly ? (
                      <span>
                        {homeAwayResultLabel(bp.result, isWhiteHome)}
                        {boardHasOfficialScore(bp) && (
                          <span className="block text-xs text-muted-foreground" data-testid="board-official-score">
                            {t("officialScoreBoard", { result: homeAwayResultLabel(bp.officialResult!, isWhiteHome) })}
                          </span>
                        )}
                      </span>
                    ) : (
                      <>
                      <Select
                        value={homeResult}
                        onValueChange={(val) => {
                          if (val !== null) {
                            handleBoardResultChange(bp.id, homeResultToApiResult(val, isWhiteHome));
                          }
                        }}
                        items={RESULT_OPTIONS_AS_ITEMS}
                      >
                        <SelectTrigger className="h-7 w-28 mx-auto text-xs" aria-label={`${tc("result")}, ${tc("board")} ${bp.boardNumber}`} {...quickResultProps(homeResult, (val) => handleBoardResultChange(bp.id, homeResultToApiResult(val, isWhiteHome)))}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {RESULT_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {boardHasOfficialScore(bp) && (
                        <span className="block text-xs text-muted-foreground" data-testid="board-official-score">
                          {t("officialScoreBoard", { result: homeAwayResultLabel(bp.officialResult!, isWhiteHome) })}
                        </span>
                      )}
                      </>
                    )}
                  </td>
                  <td className="py-1.5">
                    {awayPlayer ? (
                      !isBye &&
                      !readOnly &&
                      !leagueLineups &&
                      bp.result === "NOT_PLAYED" &&
                      !isLockingOnlineGame(bp.onlineGame) &&
                      roundData.status !== "COMPLETED" &&
                      tp.awayTeam?.members &&
                      tp.awayTeam.members.length > 0 ? (
                        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <Select
                          value={awayPlayer.id}
                          onValueChange={(val) => {
                            if (val !== null && val !== awayPlayer.id) {
                              handlePlayerSwap(bp.id, isWhiteHome ? "black" : "white", val, tp.id);
                            }
                          }}
                        >
                          <SelectTrigger className="h-7 w-full text-xs text-left">
                            <SelectValue>
                              {awayPlayer.name} ({getDisplayRating(awayPlayer, sortingDisplay)})
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {(tp.awayTeam?.members ?? []).map((m) => (
                              <SelectItem key={m.player.id} value={m.player.id}>
                                {m.player.name} ({getDisplayRating(m.player, sortingDisplay)}) [Bd {m.boardNumber}]
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <PlayerCardButton id={awayPlayer.id} name={awayPlayer.name} />
                        </span>
                      ) : (
                        <>
                          <PlayerName id={awayPlayer.id} name={awayPlayer.name} />{" "}
                          <span className="text-muted-foreground">
                            ({getDisplayRating(awayPlayer, sortingDisplay)})
                          </span>
                        </>
                      )
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
