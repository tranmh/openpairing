"use client";

// The player's screen of an online game (docs/plans/online-play.md, UI):
// both clocks, the board, the move list, resign / draw, the status line, the
// PGN once it is over, and the chat. A visitor without a seat sees a
// finished game read-only.

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, Flag, Handshake, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { deriveBoardView } from "@/lib/online/board-view";
import { otherSeat, type Seat } from "@/lib/online/types";
import { PlayBoard } from "./play-board";
import { GameChat } from "./game-chat";
import { pgnUrl } from "./online-api";
import {
  availableActions,
  drawOfferState,
  formatClockMs,
  isOver,
  moveRows,
  outcomeFor,
  resultLabel,
  startTurnOfView,
  statusKey,
  TERMINATION_KEYS,
} from "./online-logic";
import { useOnlineGame } from "./use-online-game";
import { useTickingClock } from "./use-ticking-clock";

export interface GameRoomProps {
  slugOrId: string;
  gameId: string;
}

export function GameRoom({ slugOrId, gameId }: GameRoomProps) {
  const t = useTranslations("online.play");
  const room = useOnlineGame(slugOrId, gameId);
  const clocks = useTickingClock(room.game, room.offset);
  // null: follow the live position.
  const [viewPly, setViewPly] = useState<number | null>(null);
  const basePath = `/public/tournaments/${encodeURIComponent(slugOrId)}`;

  if (room.load === "loading") {
    return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,560px)_minmax(280px,1fr)]" aria-busy="true">
        <Skeleton className="aspect-square w-full max-w-[560px]" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (room.load !== "ready" || !room.game) {
    const key = room.load === "noSeat" ? "noSeat" : room.load === "notFound" ? "notFound" : "loadFailed";
    return (
      <div className="bg-empty" data-testid="game-room-unavailable">
        <h3>{t(`unavailable.${key}`)}</h3>
        {room.load === "noSeat" && <p>{t("unavailable.noSeatHint")}</p>}
        <Link href={`${basePath}/games`} className="bg-btn link" style={{ marginTop: 8, display: "inline-block" }}>
          {t("toGamesTab")}
        </Link>
      </div>
    );
  }

  const game = room.game;
  const seat = room.seat;
  const board = deriveBoardView(game, seat, viewPly);
  const orientation: Seat = seat ?? "WHITE";
  const top = otherSeat(orientation);
  const over = isOver(game);
  const actions = availableActions(game, seat);
  const offer = drawOfferState(game, seat);
  const outcome = outcomeFor(game.result, seat);
  const name = (s: Seat) => (s === "WHITE" ? game.white : game.black);
  const canMove = !!seat && board.atLive && game.status === "ACTIVE" && !room.pending;

  async function handleMove(uci: string) {
    setViewPly(null);
    const r = await room.move(uci);
    if (!r.ok) toast.error(r.error || t("moveFailed"));
  }

  async function handleResign() {
    const r = await room.act("resign");
    if (!r.ok) toast.error(r.error || t("actionFailed"));
  }

  async function handleOfferDraw() {
    const r = await room.act("offer-draw");
    if (r.ok) toast.success(t("drawOffered"));
    else toast.error(r.error || t("actionFailed"));
  }

  async function handleAnswerDraw(accept: boolean) {
    const r = await room.act(accept ? "accept-draw" : "decline-draw");
    if (!r.ok) toast.error(r.error || t("actionFailed"));
  }

  const go = (ply: number) => setViewPly(ply >= board.totalPlies ? null : Math.max(0, ply));
  const rows = moveRows(board.sans, startTurnOfView(game));

  return (
    <div
      className="grid gap-4 lg:grid-cols-[minmax(0,560px)_minmax(280px,1fr)]"
      data-testid="game-room"
      data-status={game.status}
    >
      <div className="min-w-0 space-y-2">
        <PlayerBar
          seat={top}
          name={name(top)}
          ms={top === "WHITE" ? clocks.white : clocks.black}
          running={clocks.running === top}
          presence={seat && room.presence ? room.presence[top] : null}
          isYou={false}
        />
        <div className="w-full max-w-[560px]">
          <PlayBoard
            view={board}
            orientation={orientation}
            onMove={canMove ? handleMove : undefined}
            label={t("boardLabel", { white: game.white, black: game.black })}
          />
        </div>
        <PlayerBar
          seat={orientation}
          name={name(orientation)}
          ms={orientation === "WHITE" ? clocks.white : clocks.black}
          running={clocks.running === orientation}
          presence={null}
          isYou={seat === orientation}
        />
      </div>

      <aside className="min-w-0 space-y-3">
        <p className="text-sm" style={{ color: "var(--bg-muted)" }}>
          {t("roundBoard", { round: game.roundNumber, board: game.boardNumber })}
          {game.chess960 ? ` · ${t("chess960")}` : ""}
        </p>

        <div role="status" aria-live="polite" className="rounded-md border p-3" data-testid="game-status">
          <p className="font-semibold">
            {statusKey(game, seat) === "status.over"
              ? t("status.over", { result: resultLabel(game.result) })
              : t(statusKey(game, seat))}
          </p>
          {over && game.termination && <p className="text-sm">{t(TERMINATION_KEYS[game.termination])}</p>}
          {outcome && <p className="text-sm font-medium">{t(`outcome.${outcome}`)}</p>}
          {seat && !over && !room.connected && (
            <p className="text-xs" style={{ color: "var(--bg-muted)" }}>
              {t("reconnecting")}
            </p>
          )}
        </div>

        {offer === "incoming" && (
          <div
            className="rounded-md border-2 border-amber-500 bg-amber-50 p-3 dark:bg-amber-950"
            data-testid="draw-offer"
          >
            <p className="mb-2 font-semibold">{t("drawOfferIncoming")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={room.busy} onClick={() => handleAnswerDraw(true)}>
                {t("acceptDraw")}
              </Button>
              <Button size="sm" variant="outline" disabled={room.busy} onClick={() => handleAnswerDraw(false)}>
                {t("declineDraw")}
              </Button>
            </div>
          </div>
        )}
        {offer === "sent" && (
          <p className="text-sm" style={{ color: "var(--bg-muted)" }}>
            {t("drawOfferSent")}
          </p>
        )}

        {(actions.resign || actions.offerDraw) && (
          <div className="flex flex-wrap gap-2">
            {actions.offerDraw && (
              <Button variant="outline" size="sm" disabled={room.busy} onClick={handleOfferDraw}>
                <Handshake aria-hidden className="h-4 w-4" />
                {t("offerDraw")}
              </Button>
            )}
            {actions.resign && (
              <AlertDialog>
                <AlertDialogTrigger render={<Button variant="outline" size="sm" disabled={room.busy} />}>
                  <Flag aria-hidden className="h-4 w-4" />
                  {t("resign")}
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("resignConfirmTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("resignConfirmBody")}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={handleResign}>
                      {t("resignConfirm")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        )}

        <section className="rounded-md border p-2" aria-labelledby="online-moves-heading">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 id="online-moves-heading" className="text-sm font-semibold">
              {t("moves")}
            </h3>
            <div className="flex items-center gap-1" role="group" aria-label={t("moveNavigation")}>
              <Button variant="ghost" size="sm" aria-label={t("previousMove")} disabled={board.ply === 0} onClick={() => go(board.ply - 1)}>
                <ChevronLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("nextMove")}
                disabled={board.atLive}
                onClick={() => go(board.ply + 1)}
              >
                <ChevronRight aria-hidden className="h-4 w-4 rtl:rotate-180" />
              </Button>
              {!board.atLive && (
                <Button variant="outline" size="sm" onClick={() => setViewPly(null)} data-testid="back-to-live">
                  <Radio aria-hidden className="h-4 w-4" />
                  {over ? t("lastPosition") : t("backToLive")}
                </Button>
              )}
            </div>
          </div>
          <ol className="max-h-64 list-none overflow-y-auto p-0 text-sm" aria-label={t("moveList")} dir="ltr">
            {rows.length === 0 && (
              <li className="text-xs" style={{ color: "var(--bg-muted)" }}>
                {t("noMoves")}
              </li>
            )}
            {rows.map((row) => (
              <li key={row.number} className="grid grid-cols-[2.5rem_1fr_1fr] items-center">
                <span className="font-mono text-xs" style={{ color: "var(--bg-muted)" }}>
                  {row.number}.
                </span>
                {[row.white, row.black].map((index, i) =>
                  index === null ? (
                    <span key={i} />
                  ) : (
                    <button
                      key={i}
                      type="button"
                      className="rounded px-1 text-start font-mono focus-visible:outline focus-visible:outline-2"
                      style={
                        index + 1 === board.ply
                          ? { background: "var(--bg-accent)", color: "var(--bg-inv)", fontWeight: 600 }
                          : undefined
                      }
                      aria-current={index + 1 === board.ply ? "step" : undefined}
                      onClick={() => go(index + 1)}
                    >
                      {board.sans[index]}
                    </button>
                  ),
                )}
              </li>
            ))}
          </ol>
        </section>

        {game.status === "FINISHED" && (
          <a
            href={pgnUrl(slugOrId, gameId)}
            download
            className="inline-flex items-center gap-1 text-sm underline underline-offset-2"
            data-testid="pgn-download"
          >
            <Download aria-hidden className="h-4 w-4" />
            {t("downloadPgn")}
          </a>
        )}

        {seat && room.chatEnabled && (
          <GameChat messages={room.messages} seat={seat} opponentName={name(otherSeat(seat))} onSend={room.chat} />
        )}
      </aside>
    </div>
  );
}

function PlayerBar({
  seat,
  name,
  ms,
  running,
  presence,
  isYou,
}: {
  seat: Seat;
  name: string;
  ms: number;
  running: boolean;
  /** The opponent's connection: true / false, null when not known or not shown. */
  presence: boolean | null;
  isYou: boolean;
}) {
  const t = useTranslations("online.play");
  const low = running && ms < 10_000;
  return (
    <div
      className="flex w-full max-w-[560px] items-center justify-between gap-2"
      data-testid={`player-bar-${seat}`}
      data-running={running || undefined}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className={`inline-block h-3 w-3 shrink-0 rounded-sm border ${seat === "WHITE" ? "bg-white" : "bg-neutral-900"}`}
        />
        <span className={`truncate ${running ? "font-semibold" : ""}`}>{name}</span>
        {isYou && (
          <span className="shrink-0 text-xs" style={{ color: "var(--bg-muted)" }}>
            ({t("you")})
          </span>
        )}
        {presence !== null && (
          <span className="flex shrink-0 items-center gap-1 text-xs" style={{ color: "var(--bg-muted)" }}>
            <span
              aria-hidden="true"
              className={`inline-block h-2 w-2 rounded-full ${presence ? "bg-green-600" : "bg-neutral-400"}`}
            />
            {presence ? t("opponentOnline") : t("opponentOffline")}
          </span>
        )}
      </span>
      <span
        role="timer"
        aria-label={t("clockOf", { name })}
        className={`shrink-0 rounded px-2 py-0.5 font-mono text-lg tabular-nums ${
          running ? (low ? "bg-red-700 text-white" : "bg-foreground text-background") : "bg-muted"
        }`}
        dir="ltr"
      >
        {formatClockMs(ms)}
      </span>
    </div>
  );
}
