"use client";

import { Fragment, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeftRight, Pencil } from "lucide-react";
import { Chess960SpChip } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import { columnHeads, headText } from "@/components/knockout/match-table";
import { useHalves } from "@/components/knockout/points";
import { useGameFormat } from "@/components/match-format/game-format";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { hasWinner } from "@/lib/encounter/games";
import type { GameResult } from "@/generated/prisma/client";
import type { MatchCell, MatchView } from "@/lib/knockout/match-view";
import { RESULT_OPTIONS, getResultLabel } from "@/lib/pairing/result-display";
import { BoardNumber } from "./board-number";
import type { KoPairingData } from "./ko-bracket-logic";
import { PlayerName } from "./player-card";
import { QuickResults, quickResultProps } from "./quick-results";

/** What the director may do with a match's games; absent = the list is read-only. */
export interface KoMatchActions {
  enterResult: (roundNumber: number, pairingId: string, result: string) => unknown;
  /** Another result in a completed round: it is reopened for it. Absent without the right to reopen. */
  correctResult?: (roundNumber: number, pairingId: string, result: string) => unknown;
  /** White and Black of an Armageddon change places (before the game). */
  swapArmageddon?: (roundNumber: number, pairingId: string) => unknown;
  /** Another board for the match, named by its first game. */
  moveBoard?: (roundNumber: number, pairingId: string, board: number) => unknown;
  /** A game's Chess960 position may be set; `onUpdated` afterwards. */
  position?: { tournamentId: string; onUpdated: () => void };
}

/** A heading in the list, above the match `first`: the bracket a match belongs to. */
export interface KoRoundGroup {
  label: string;
  first: string | undefined;
}

const MIRRORED: Record<string, string> = {
  WHITE_WIN: "BLACK_WIN",
  BLACK_WIN: "WHITE_WIN",
  WHITE_WIN_FORFEIT: "BLACK_WIN_FORFEIT",
  BLACK_WIN_FORFEIT: "WHITE_WIN_FORFEIT",
};

/**
 * A stored result (White : Black) read as player A : player B, or the other
 * way round: "WHITE_WIN" then means "A wins".
 */
export function fromSideA(result: string, aIsWhite: boolean): string {
  return aIsWhite ? result : (MIRRORED[result] ?? result);
}

/** A game's result as A : B; a drawn Armageddon counts ½ for White and 1 for Black. */
export function sideAResultLabel(resultOfA: string, cell: Pick<MatchCell, "stage" | "aIsWhite">): string {
  if (resultOfA === "NOT_PLAYED") return "–";
  if (resultOfA === "DRAW" && cell.stage === "ARMAGEDDON") return cell.aIsWhite ? "½ - 1" : "1 - ½";
  return getResultLabel(resultOfA);
}

/**
 * Matches of several games (a knockout round, Swiss encounters) as blocks: board, player A, the games one
 * below the other, player B. The players keep their sides through the whole
 * match and every result reads A : B; the bars beside it show the pieces of
 * each. All regular games stand there from the start; those a decided match no
 * longer needs go, a tiebreak joins when the match is level. Used by the round
 * list, with one match by the dialog of the bracket, and without `actions`
 * (then `matches` is all it needs) by the public page.
 */
export function KoMatchList({
  matches,
  pairingOf,
  roundStatus,
  chess960Game = false,
  actions,
  notes,
  boardNotes,
  nameNotes,
  drawsAllowed = true,
  oneMatch = false,
  bidding,
  groups,
}: {
  matches: readonly MatchView[];
  /** Two rounds played side by side: whose matches begin where. */
  groups?: readonly KoRoundGroup[];
  pairingOf?: (pairingId: string) => KoPairingData | undefined;
  roundStatus?: (roundNumber: number) => string | undefined;
  /** GAME mode: a position per game. */
  chess960Game?: boolean;
  actions?: KoMatchActions;
  /** Shown under a game's result, by its id (the public page's live badge). */
  notes?: Readonly<Record<string, ReactNode>>;
  /** Beside a match's board, by the match's key. */
  boardNotes?: Readonly<Record<string, ReactNode>>;
  /** Beside a player's name, by the player's id. */
  nameNotes?: Readonly<Record<string, ReactNode>>;
  /** The only match of its tournament: no order of matches to choose. */
  oneMatch?: boolean;
  /** False: a game is won by one of the two. */
  drawsAllowed?: boolean;
  /** An Armageddon whose colours the players' bids decide: no change of colours by hand. */
  bidding?: (pairingId: string) => boolean;
}) {
  const t = useTranslations("pairing");
  const tk = useTranslations("knockout");
  const ts = useTranslations("standings");
  const tc = useTranslations("common");
  const halves = useHalves();
  const formatOf = useGameFormat();
  const [correcting, setCorrecting] = useState<string | null>(null);
  const choices = drawsAllowed ? RESULT_OPTIONS : RESULT_OPTIONS.filter((o) => o.value === "NOT_PLAYED" || hasWinner(o.value as GameResult));
  const anyOpen = matches.some((m) => m.cells.some((c) => c.open && roundStatus?.(c.roundNumber) !== "COMPLETED"));

  return (
    <QuickResults enabled={actions !== undefined && anyOpen} severalGames={!oneMatch && matches.some((m) => m.cells.length > 1)}>
      {/* Left is player A in every language, as the keys say. */}
      <div className="ko-list" dir="ltr">
        {matches.map((match) => {
          const names = `${match.a?.name ?? "–"} – ${match.b?.name ?? (match.bye ? t("byeParens") : "–")}`;
          const shown = match.cells;
          const heads = columnHeads(match.cells);
          const first = shown[0];
          const moveBoard = actions?.moveBoard;
          const movable = moveBoard && first && first.stage === null && roundStatus?.(first.roundNumber) !== "COMPLETED";
          const won = (side: MatchView["a"]) => (match.winnerId !== null && !match.bye && side?.id === match.winnerId ? " won" : "");
          const group = groups?.find((g) => g.first === match.key);
          return (
            <Fragment key={match.key}>
            {group && <h3 className="ko-list-head">{group.label}</h3>}
            <section className="ko-block" aria-label={names}>
              <div className="ko-block-board">
                {!match.bye && first && (
                  <>
                    <span className="ko-block-word">{tc("board")}</span>
                    <BoardNumber
                      board={match.board ?? 1}
                      onMove={movable ? (board) => moveBoard(first.roundNumber, first.pairingId, board) : undefined}
                    />
                    {boardNotes?.[match.key]}
                  </>
                )}
              </div>
              <div className={`ko-block-name a${won(match.a)}`}>
                <span>{match.a && <PlayerName id={match.a.id} name={match.a.name} />}</span>
                {match.a && nameNotes?.[match.a.id]}
              </div>
              <div className="ko-block-games">
                {shown.map((cell, i) => {
                  const pairing = pairingOf?.(cell.pairingId);
                  const completed = roundStatus?.(cell.roundNumber) === "COMPLETED";
                  const editable = actions !== undefined && (!completed || correcting === cell.pairingId);
                  const own = fromSideA(pairing?.result ?? cell.result, cell.aIsWhite);
                  const enter = (resultOfA: string) => {
                    const result = fromSideA(resultOfA, cell.aIsWhite);
                    if (!completed) return actions?.enterResult(cell.roundNumber, cell.pairingId, result);
                    setCorrecting(null);
                    return actions?.correctResult?.(cell.roundNumber, cell.pairingId, result);
                  };
                  const format = formatOf(cell, true);
                  const number = cell.stage === null ? t("match", { index: heads[i].n }) : headText(heads[i], tk);
                  const label = format ? `${number} (${format})` : number;
                  const options = Object.fromEntries(RESULT_OPTIONS.map((o) => [o.value, sideAResultLabel(o.value, cell)]));
                  return (
                    <div key={cell.pairingId} className="ko-block-game" data-testid={`ko-game-${cell.pairingId}`}>
                      <PieceBar white={cell.aIsWhite} />
                      {editable ? (
                        <Select value={own} onValueChange={(value) => value && void enter(value)} items={options}>
                          <SelectTrigger
                            className="h-8 w-full"
                            aria-label={`${label}: ${names}`}
                            {...quickResultProps(own, enter, { drawsAllowed, game: i + 1 })}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {choices.map((o) => (
                              <SelectItem key={o.value} value={o.value}>{options[o.value]}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : actions?.correctResult ? (
                        <button
                          type="button"
                          className="ko-block-result"
                          title={tk("entry.correct")}
                          aria-label={`${label}: ${sideAResultLabel(own, cell)} – ${tk("entry.correct")}`}
                          onClick={() => setCorrecting(cell.pairingId)}
                        >
                          {sideAResultLabel(own, cell)}
                          <Pencil className="h-3 w-3 print:hidden" aria-hidden="true" />
                        </button>
                      ) : (
                        <span className="ko-block-result">{sideAResultLabel(own, cell)}</span>
                      )}
                      <PieceBar white={!cell.aIsWhite} />
                      {format && (
                        <span className="ko-block-note" data-testid="game-format">
                          {format}
                        </span>
                      )}
                      {cell.stage !== null && (
                        <span className="ko-block-note">
                          {label}
                          {editable && cell.stage === "ARMAGEDDON" && cell.open && !completed && !bidding?.(cell.pairingId) && actions.swapArmageddon && (
                            <button
                              type="button"
                              className="bg-btn ghost sm print:hidden"
                              aria-label={t("swapColors")}
                              title={t("swapColors")}
                              onClick={() => void actions.swapArmageddon?.(cell.roundNumber, cell.pairingId)}
                            >
                              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </span>
                      )}
                      {notes?.[cell.pairingId] && <span className="ko-block-note">{notes[cell.pairingId]}</span>}
                      {chess960Game && pairing?.chess960Sp != null && (
                        <span className="ko-block-note">
                          <Chess960SpChip sp={pairing.chess960Sp} />
                          {actions?.position && !completed && (
                            <PositionOverrideDialog
                              tournamentId={actions.position.tournamentId}
                              roundNumber={cell.roundNumber}
                              pairingId={cell.pairingId}
                              currentSp={pairing.chess960Sp}
                              onUpdated={actions.position.onUpdated}
                            />
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
                {match.bye && match.totalA !== null && (
                  <div className="ko-block-total">{halves(match.totalA)} (bye)</div>
                )}
                {match.cells.length > 1 && match.totalA !== null && (
                  <div className="ko-block-total">
                    {ts("overall")} {halves(match.totalA)} : {halves(match.totalB)}
                  </div>
                )}
              </div>
              <div className={`ko-block-name b${won(match.b)}`} style={match.bye ? { color: "var(--bg-muted)" } : undefined}>
                {match.bye ? t("byeParens") : <span>{match.b && <PlayerName id={match.b.id} name={match.b.name} />}</span>}
                {match.b && nameNotes?.[match.b.id]}
              </div>
            </section>
            </Fragment>
          );
        })}
      </div>
      {correcting !== null && (
        <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 6 }}>{tk("entry.correctHint")}</p>
      )}
    </QuickResults>
  );
}

/** The pieces a player has in a game: a narrow bar, white or black, outlined on every background. */
function PieceBar({ white }: { white: boolean }) {
  const t = useTranslations("pairing");
  return (
    <span className={`ko-bar ${white ? "white" : "black"}`}>
      <span className="sr-only">{white ? t("white") : t("black")}</span>
    </span>
  );
}
