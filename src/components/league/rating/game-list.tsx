"use client";

import { useId, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { ConfirmDialog } from "@/components/league/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { RatedResult } from "@/lib/club-rating/elo";
import type { GameAction } from "@/lib/club-rating/game-rules";
import { RATING_MODES } from "@/lib/club-rating/settings";
import { decideGame, deleteGame, editGame, type GameEdit } from "./rating-api";
import { RESULT_LABEL } from "./rating-logic";
import { useClubAction } from "./use-club-action";

export interface GameItem {
  id: string;
  mode: (typeof RATING_MODES)[number];
  result: RatedResult;
  day: string;
  status: "PENDING" | "CONFIRMED" | "DISPUTED" | "REJECTED";
  disputeReason: string | null;
  revision: number;
  white: { id: string; name: string };
  black: { id: string; name: string };
  /** What the viewer may do with it (`allowedActions`). */
  actions: GameAction[];
}

const VARIANT = { PENDING: "outline", CONFIRMED: "secondary", DISPUTED: "destructive", REJECTED: "outline" } as const;

/** Games outside tournaments, each with the actions the viewer has. */
export function GameList({ clubId, games, today, testId }: { clubId: string; games: GameItem[]; today: string; testId: string }) {
  return (
    <ul className="divide-y text-sm" data-testid={testId}>
      {games.map((g) => (
        <GameRow key={g.id} clubId={clubId} game={g} today={today} />
      ))}
    </ul>
  );
}

function GameRow({ clubId, game, today }: { clubId: string; game: GameItem; today: string }) {
  const t = useTranslations("clubRating");
  const tc = useTranslations("common");
  const tm = useTranslations("timeControlType");
  const format = useFormatter();
  const { busy, run } = useClubAction();
  const [open, setOpen] = useState<"edit" | "dispute" | "delete" | null>(null);
  const [reason, setReason] = useState("");
  const may = (a: GameAction) => game.actions.includes(a);
  const close = () => setOpen(null);
  const decide = (action: "confirm" | "dispute" | "reject") =>
    void run(() => decideGame(clubId, game.id, { action, revision: game.revision, ...(action === "dispute" ? { reason } : {}) }), close);

  if (open === "edit") {
    return (
      <li className="py-3">
        <EditGame game={game} today={today} busy={busy} onCancel={close} onSave={(body) => void run(() => editGame(clubId, game.id, body), close)} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2" data-testid={`club-game-${game.id}`}>
      <div className="min-w-0 flex-1 basis-56">
        <div className="font-medium">
          {game.white.name} <span className="tabular-nums whitespace-nowrap">{RESULT_LABEL[game.result]}</span> {game.black.name}
        </div>
        <div className="text-xs text-muted-foreground">
          {format.dateTime(new Date(`${game.day}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" })} · {tm(game.mode)}
        </div>
        {game.status === "DISPUTED" && game.disputeReason && <div className="text-xs">„{game.disputeReason}“</div>}
      </div>
      <Badge variant={VARIANT[game.status]}>{t(`status.${game.status}`)}</Badge>
      <div className="flex flex-wrap gap-2">
        {may("confirm") && (
          <Button type="button" size="sm" disabled={busy} onClick={() => decide("confirm")}>
            {tc("confirm")}
          </Button>
        )}
        {may("reject") && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => decide("reject")}>
            {tc("reject")}
          </Button>
        )}
        {may("dispute") && open !== "dispute" && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setOpen("dispute")}>
            {t("dispute")}
          </Button>
        )}
        {may("edit") && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen("edit")}>
            {tc("edit")}
          </Button>
        )}
        {may("delete") && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen("delete")}>
            {tc("delete")}
          </Button>
        )}
      </div>
      {open === "dispute" && (
        <form
          className="flex w-full flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            decide("dispute");
          }}
        >
          <label className="bg-field flex-1 basis-56">
            <span className="bg-label">{t("reason")}</span>
            <input className="bg-input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </label>
          <Button type="submit" size="sm" disabled={busy}>
            {t("dispute")}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={close}>
            {tc("cancel")}
          </Button>
        </form>
      )}
      <ConfirmDialog
        open={open === "delete"}
        title={t("deleteGame")}
        description={`${game.white.name} ${RESULT_LABEL[game.result]} ${game.black.name}`}
        confirmLabel={tc("delete")}
        busy={busy}
        destructive
        onConfirm={() => void run(() => deleteGame(clubId, game.id), close)}
        onCancel={close}
        testId="club-game-delete"
      />
    </li>
  );
}

function EditGame({ game, today, busy, onSave, onCancel }: { game: GameItem; today: string; busy: boolean; onSave: (body: GameEdit) => void; onCancel: () => void }) {
  const t = useTranslations("clubRating");
  const tc = useTranslations("common");
  const tm = useTranslations("timeControlType");
  const ids = useId();
  const { register, handleSubmit } = useForm<Omit<GameEdit, "revision">>({
    defaultValues: { whiteMemberId: game.white.id, mode: game.mode, result: game.result, playedAt: game.day },
  });
  return (
    <form className="space-y-3" onSubmit={handleSubmit((v) => onSave({ ...v, revision: game.revision }))}>
      <div className="bg-grid-3">
        <label className="bg-field" htmlFor={`${ids}-white`}>
          <span className="bg-label">{tc("white")}</span>
          <select id={`${ids}-white`} className="bg-select" {...register("whiteMemberId")}>
            {[game.white, game.black].map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-result`}>
          <span className="bg-label">{tc("result")}</span>
          <select id={`${ids}-result`} className="bg-select" {...register("result")}>
            {(["WHITE_WIN", "DRAW", "BLACK_WIN"] as const).map((r) => (
              <option key={r} value={r}>
                {RESULT_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-mode`}>
          <span className="bg-label">{t("mode")}</span>
          <select id={`${ids}-mode`} className="bg-select" {...register("mode")}>
            {RATING_MODES.map((m) => (
              <option key={m} value={m}>
                {tm(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="bg-field" htmlFor={`${ids}-date`}>
          <span className="bg-label">{tc("date")}</span>
          <input id={`${ids}-date`} type="date" className="bg-input" required max={today} {...register("playedAt")} />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {tc("save")}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
          {tc("cancel")}
        </Button>
      </div>
    </form>
  );
}
