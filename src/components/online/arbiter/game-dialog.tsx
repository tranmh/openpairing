"use client";

// One game as the arbiter sees it (docs/plans/online-play.md, UI): the
// read-only board with the move list and navigation, both clocks, the chat,
// the PGN, and the controls the game's status allows — pause / resume, set
// clocks, adjudicate, abort, restart. A read-only viewer gets no controls and
// no chat input.

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, Pause, Play, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { deriveBoardView } from "@/lib/online/board-view";
import { ADJUDICATION_RESULTS } from "@/lib/online/outcome";
import type { OnlineResult, Seat } from "@/lib/online/types";
import { PlayBoard } from "../play-board";
import { GameChat } from "../game-chat";
import { formatClockMs, moveRows, resultLabel, startTurnOfView, TERMINATION_KEYS } from "../online-logic";
import { useTickingClock } from "../use-ticking-clock";
import { arbiterPgnUrl, type ArbiterControlBody } from "./arbiter-api";
import {
  awaitsSettle,
  controlsFor,
  msToInput,
  parseClockInput,
  STATUS_KEYS,
  type ArbiterGame,
} from "./arbiter-logic";
import type { ArbiterOutcome } from "./use-arbiter-games";
import type { ChatMessage } from "../online-logic";

/** The `online.arbiter` key of each adjudication result. */
const ADJUDICATION_KEYS: Record<(typeof ADJUDICATION_RESULTS)[number], string> = {
  WHITE_WIN: "results.WHITE_WIN",
  BLACK_WIN: "results.BLACK_WIN",
  DRAW: "results.DRAW",
  WHITE_WIN_FORFEIT: "results.WHITE_WIN_FORFEIT",
  BLACK_WIN_FORFEIT: "results.BLACK_WIN_FORFEIT",
  DOUBLE_FORFEIT: "results.DOUBLE_FORFEIT",
};

export interface GameDialogProps {
  tournamentId: string;
  /** The game on show; null: the dialog is closed. */
  game: ArbiterGame | null;
  offset: number;
  readOnly: boolean;
  chatEnabled: boolean;
  messages: ChatMessage[];
  busy: boolean;
  onClose: () => void;
  onControl: (gameId: string, body: ArbiterControlBody) => Promise<ArbiterOutcome>;
  onLoadChat: (gameId: string) => Promise<void>;
  onChat: (gameId: string, text: string) => Promise<ArbiterOutcome>;
}

export function GameDialog(props: GameDialogProps) {
  const { game, onClose } = props;
  return (
    <Dialog open={game !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl" data-testid="game-dialog">
        {game && <GameDialogBody key={game.id} {...props} game={game} />}
      </DialogContent>
    </Dialog>
  );
}

function GameDialogBody({
  tournamentId,
  game,
  offset,
  readOnly,
  chatEnabled,
  messages,
  busy,
  onClose,
  onControl,
  onLoadChat,
  onChat,
}: GameDialogProps & { game: ArbiterGame }) {
  const t = useTranslations("online.arbiter");
  const tp = useTranslations("online.play");
  const clocks = useTickingClock(game, offset);
  // null: follow the live position.
  const [viewPly, setViewPly] = useState<number | null>(null);
  const board = deriveBoardView(game, null, viewPly);
  const controls = controlsFor(game, readOnly);
  const over = game.status === "FINISHED" || game.status === "ABORTED";
  const gameId = game.id;

  useEffect(() => {
    if (chatEnabled) void onLoadChat(gameId);
    // Once per game opened; the stream adds new messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, chatEnabled]);

  async function send(body: ArbiterControlBody, success?: string): Promise<boolean> {
    const r = await onControl(gameId, body);
    if (!r.ok) {
      toast.error(r.error || t("controlFailed"));
      return false;
    }
    if (success) toast.success(success);
    return true;
  }

  async function handleRestart() {
    if (await send({ action: "restart" }, t("restarted"))) onClose();
  }

  const go = (ply: number) => setViewPly(ply >= board.totalPlies ? null : Math.max(0, ply));
  const rows = moveRows(board.sans, startTurnOfView(game));
  const anyControl = Object.values(controls).some(Boolean);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("dialogTitle", { board: game.boardNumber, white: game.white, black: game.black })}</DialogTitle>
        <DialogDescription>
          {t("dialogDescription", { round: game.roundNumber })}
          {game.chess960 ? ` · ${tp("chess960")}` : ""}
        </DialogDescription>
      </DialogHeader>

      <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <ClockBar seat="BLACK" name={game.black} ms={clocks.black} running={clocks.running === "BLACK"} />
          <div className="w-full max-w-[420px]">
            <PlayBoard view={board} orientation="WHITE" label={tp("boardLabel", { white: game.white, black: game.black })} />
          </div>
          <ClockBar seat="WHITE" name={game.white} ms={clocks.white} running={clocks.running === "WHITE"} />
        </div>

        <div className="min-w-0 space-y-3">
          <div role="status" aria-live="polite" className="rounded-md border p-3" data-testid="dialog-status">
            <p className="font-semibold">
              {t(STATUS_KEYS[game.status])}
              {game.status === "FINISHED" ? ` · ${resultLabel(game.result)}` : ""}
            </p>
            {over && game.termination && <p className="text-sm">{tp(TERMINATION_KEYS[game.termination])}</p>}
            {awaitsSettle(game) && <p className="text-sm text-amber-800 dark:text-amber-300">{t("notSettled")}</p>}
          </div>

          {anyControl && (
            <section className="space-y-3 rounded-md border p-3" aria-label={t("controls")} data-testid="game-controls">
              <div className="flex flex-wrap gap-2">
                {controls.pause && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ action: "pause" })}>
                    <Pause aria-hidden className="h-4 w-4" />
                    {t("pause")}
                  </Button>
                )}
                {controls.resume && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void send({ action: "resume" })}>
                    <Play aria-hidden className="h-4 w-4" />
                    {t("resume")}
                  </Button>
                )}
                {controls.abort && (
                  <ConfirmButton
                    label={t("abort")}
                    title={t("abortTitle")}
                    body={t("abortBody")}
                    confirm={t("abortConfirm")}
                    disabled={busy}
                    onConfirm={() => void send({ action: "abort" }, t("aborted"))}
                  />
                )}
                {controls.restart && (
                  <ConfirmButton
                    label={t("restart")}
                    title={t("restartTitle")}
                    body={t("restartBody")}
                    confirm={t("restartConfirm")}
                    disabled={busy}
                    onConfirm={() => void handleRestart()}
                  />
                )}
              </div>
              {controls.setClocks && (
                <SetClocksForm
                  initialWhite={clocks.white}
                  initialBlack={clocks.black}
                  white={game.white}
                  black={game.black}
                  disabled={busy}
                  onSubmit={(whiteMs, blackMs) => send({ action: "set-clocks", whiteMs, blackMs }, t("clocksSet"))}
                />
              )}
              {controls.adjudicate && (
                <AdjudicateForm
                  disabled={busy}
                  onSubmit={(result) => void send({ action: "adjudicate", result }, t("adjudicated"))}
                />
              )}
            </section>
          )}

          <section className="rounded-md border p-2" aria-labelledby="arbiter-moves-heading">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h3 id="arbiter-moves-heading" className="text-sm font-semibold">
                {tp("moves")}
              </h3>
              <div className="flex items-center gap-1" role="group" aria-label={tp("moveNavigation")}>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={tp("previousMove")}
                  disabled={board.ply === 0}
                  onClick={() => go(board.ply - 1)}
                >
                  <ChevronLeft aria-hidden className="h-4 w-4 rtl:rotate-180" />
                </Button>
                <Button variant="ghost" size="sm" aria-label={tp("nextMove")} disabled={board.atLive} onClick={() => go(board.ply + 1)}>
                  <ChevronRight aria-hidden className="h-4 w-4 rtl:rotate-180" />
                </Button>
                {!board.atLive && (
                  <Button variant="outline" size="sm" onClick={() => setViewPly(null)}>
                    <Radio aria-hidden className="h-4 w-4" />
                    {over ? tp("lastPosition") : tp("backToLive")}
                  </Button>
                )}
              </div>
            </div>
            <ol className="max-h-48 list-none overflow-y-auto p-0 text-sm" aria-label={tp("moveList")} dir="ltr">
              {rows.length === 0 && <li className="text-xs text-muted-foreground">{tp("noMoves")}</li>}
              {rows.map((row) => (
                <li key={row.number} className="grid grid-cols-[2.5rem_1fr_1fr] items-center">
                  <span className="font-mono text-xs text-muted-foreground">{row.number}.</span>
                  {[row.white, row.black].map((index, i) =>
                    index === null ? (
                      <span key={i} />
                    ) : (
                      <button
                        key={i}
                        type="button"
                        className={`rounded px-1 text-start font-mono focus-visible:outline focus-visible:outline-2 ${
                          index + 1 === board.ply ? "bg-foreground font-semibold text-background" : ""
                        }`}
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

          <a
            href={arbiterPgnUrl(tournamentId, gameId)}
            download
            className="inline-flex items-center gap-1 text-sm underline underline-offset-2"
            data-testid="arbiter-pgn-download"
          >
            <Download aria-hidden className="h-4 w-4" />
            {tp("downloadPgn")}
          </a>

          {chatEnabled ? (
            <GameChat
              messages={messages}
              seat="ARBITER"
              playerNames={{ WHITE: game.white, BLACK: game.black }}
              onSend={readOnly ? undefined : (text) => onChat(gameId, text)}
            />
          ) : (
            <p className="text-xs text-muted-foreground">{t("chatOff")}</p>
          )}
        </div>
      </div>
    </>
  );
}

function ClockBar({ seat, name, ms, running }: { seat: Seat; name: string; ms: number; running: boolean }) {
  const t = useTranslations("online.arbiter");
  return (
    <div className="flex w-full max-w-[420px] items-center justify-between gap-2" data-testid={`clock-bar-${seat}`} data-running={running || undefined}>
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className={`inline-block h-3 w-3 shrink-0 rounded-sm border ${seat === "WHITE" ? "bg-white" : "bg-neutral-900"}`}
        />
        <span className={`truncate ${running ? "font-semibold" : ""}`}>{name}</span>
      </span>
      <span
        role="timer"
        aria-label={t("clockOf", { name })}
        className={`shrink-0 rounded px-2 py-0.5 font-mono text-lg tabular-nums ${
          running ? (ms < 10_000 ? "bg-red-700 text-white" : "bg-foreground text-background") : "bg-muted"
        }`}
        dir="ltr"
      >
        {formatClockMs(ms)}
      </span>
    </div>
  );
}

function ConfirmButton({
  label,
  title,
  body,
  confirm,
  disabled,
  onConfirm,
}: {
  label: string;
  title: string;
  body: ReactNode;
  confirm: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations("online.arbiter");
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button size="sm" variant="outline" disabled={disabled} />}>{label}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SetClocksForm({
  initialWhite,
  initialBlack,
  white,
  black,
  disabled,
  onSubmit,
}: {
  initialWhite: number;
  initialBlack: number;
  white: string;
  black: string;
  disabled: boolean;
  onSubmit: (whiteMs: number, blackMs: number) => Promise<boolean>;
}) {
  const t = useTranslations("online.arbiter");
  const [open, setOpen] = useState(false);
  const [whiteText, setWhiteText] = useState("");
  const [blackText, setBlackText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const whiteMs = parseClockInput(whiteText);
  const blackMs = parseClockInput(blackText);

  function show() {
    setWhiteText(msToInput(initialWhite));
    setBlackText(msToInput(initialBlack));
    setSubmitted(false);
    setOpen(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (whiteMs === null || blackMs === null) return;
    if (await onSubmit(whiteMs, blackMs)) setOpen(false);
  }

  if (!open) {
    return (
      <Button size="sm" variant="outline" disabled={disabled} onClick={show}>
        {t("setClocks")}
      </Button>
    );
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void, invalid: boolean) => (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => set(e.target.value)}
        inputMode="numeric"
        placeholder="15:00"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : "set-clocks-hint"}
        className="font-mono"
        dir="ltr"
      />
      {invalid && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {t("clockInvalid")}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-2" aria-label={t("setClocks")} data-testid="set-clocks-form">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {field("set-clock-white", t("clockFor", { name: white }), whiteText, setWhiteText, submitted && whiteMs === null)}
        {field("set-clock-black", t("clockFor", { name: black }), blackText, setBlackText, submitted && blackMs === null)}
      </div>
      <p id="set-clocks-hint" className="text-xs text-muted-foreground">
        {t("setClocksHint")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={disabled}>
          {t("setClocksSave")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}

function AdjudicateForm({ disabled, onSubmit }: { disabled: boolean; onSubmit: (result: OnlineResult) => void }) {
  const t = useTranslations("online.arbiter");
  const [result, setResult] = useState<OnlineResult | null>(null);
  const items: Record<string, string> = {};
  for (const r of ADJUDICATION_RESULTS) items[r] = t(ADJUDICATION_KEYS[r]);

  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="adjudicate-form">
      <div className="min-w-0 flex-1 space-y-1">
        <Label htmlFor="adjudicate-result">{t("adjudicateLabel")}</Label>
        <Select value={result} onValueChange={(v) => setResult((v as OnlineResult | null) ?? null)} items={items}>
          <SelectTrigger id="adjudicate-result" className="w-full min-w-0">
            <SelectValue placeholder={t("adjudicatePlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {ADJUDICATION_RESULTS.map((r) => (
              <SelectItem key={r} value={r}>
                {t(ADJUDICATION_KEYS[r])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ConfirmButton
        label={t("adjudicate")}
        title={t("adjudicateTitle")}
        body={result ? t("adjudicateBody", { result: t(ADJUDICATION_KEYS[result]) }) : ""}
        confirm={t("adjudicateConfirm")}
        disabled={disabled || result === null}
        onConfirm={() => {
          if (result) onSubmit(result);
        }}
      />
    </div>
  );
}
