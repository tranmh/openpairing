"use client";

// The arbiter's Online tab (docs/plans/online-play.md, UI): pick a round,
// start its boards, watch every game live and open one to control it.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHelp } from "@/components/ui/section-help";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { defaultRound, gamesOfRound, roundCounts, roundNumbers } from "./arbiter-logic";
import { GameDialog } from "./game-dialog";
import { GameGrid } from "./game-grid";
import { useArbiterGames } from "./use-arbiter-games";

export interface OnlineTabProps {
  tournamentId: string;
  /** A foreign arbiter: may watch, sees no controls and no chat input. */
  readOnly: boolean;
  /** The tournament's chat is on. */
  chatEnabled: boolean;
}

export function OnlineTab({ tournamentId, readOnly, chatEnabled }: OnlineTabProps) {
  const t = useTranslations("online.arbiter");
  const arbiter = useArbiterGames(tournamentId);
  // null: follow the default round.
  const [picked, setPicked] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  if (arbiter.load === "loading") {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-9 w-64" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    );
  }
  if (arbiter.load === "failed") {
    return (
      <p className="rounded-md border border-dashed p-6 text-center text-sm" data-testid="online-load-failed">
        {t("loadFailed")}
      </p>
    );
  }

  const numbers = roundNumbers(arbiter.rounds, arbiter.games);
  const roundNumber = picked !== null && numbers.includes(picked) ? picked : defaultRound(arbiter.rounds, arbiter.games);
  const round = arbiter.rounds.find((r) => r.roundNumber === roundNumber);
  const games = roundNumber === null ? [] : gamesOfRound(arbiter.games, roundNumber);
  const counts = roundCounts(games, round);
  const startable = round?.startable ?? 0;
  const openGame = arbiter.games.find((g) => g.id === openId) ?? null;

  async function handleStart() {
    if (roundNumber === null) return;
    const r = await arbiter.start(roundNumber);
    if (r.ok) toast.success(t("started", { count: r.started }));
    else toast.error(r.error || t("startFailed"));
  }

  const roundItems: Record<string, string> = {};
  for (const n of numbers) roundItems[String(n)] = t("roundOption", { round: n });

  return (
    <div className="min-w-0 space-y-4" data-testid="online-tab">
      <div>
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <SectionHelp text={t("section")} />
      </div>

      {numbers.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="no-rounds">
          {t("noRounds")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="online-round">{t("round")}</Label>
              <Select
                value={roundNumber === null ? null : String(roundNumber)}
                onValueChange={(v) => {
                  if (v) setPicked(Number(v));
                }}
                items={roundItems}
              >
                <SelectTrigger id="online-round" className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {numbers.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {t("roundOption", { round: n })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!readOnly && startable > 0 && (
              <AlertDialog>
                <AlertDialogTrigger render={<Button disabled={arbiter.busy} data-testid="start-round" />}>
                  <PlayCircle aria-hidden className="h-4 w-4" />
                  {t("startRound", { count: startable })}
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("startTitle", { round: roundNumber ?? 0 })}</AlertDialogTitle>
                    <AlertDialogDescription>{t("startBody", { count: startable })}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void handleStart()}>{t("startConfirm")}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>

          <p className="text-sm" role="status" data-testid="online-summary">
            {t("summary", { ...counts })}
            {!arbiter.connected && <span className="ms-2 text-xs text-muted-foreground">{t("reconnecting")}</span>}
          </p>

          <GameGrid games={games} offset={arbiter.offset} onOpen={setOpenId} />
        </>
      )}

      <GameDialog
        tournamentId={tournamentId}
        game={openGame}
        offset={arbiter.offset}
        readOnly={readOnly}
        chatEnabled={chatEnabled}
        messages={openId ? (arbiter.chats[openId] ?? []) : []}
        busy={arbiter.busy}
        onClose={() => setOpenId(null)}
        onControl={arbiter.control}
        onLoadChat={arbiter.loadChat}
        onChat={arbiter.chat}
      />
    </div>
  );
}
