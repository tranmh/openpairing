"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { spToFen, isStandardStart } from "@/lib/chess960";
import { BoardDiagram } from "./board-diagram";
import { CopyFenButton } from "./copy-fen-button";

/**
 * "Starting position #518 + FEN + diagram" block shown above pairing lists
 * (TOURNAMENT/ROUND modes). `actions` hosts the arbiter override dialog on
 * dashboard surfaces and stays empty on public/kiosk/print surfaces.
 */
export function Chess960PositionBlock({
  sp,
  compact = false,
  actions,
}: {
  sp: number;
  compact?: boolean;
  actions?: ReactNode;
}) {
  const t = useTranslations("chess960");
  const fen = spToFen(sp);

  return (
    <div
      data-testid="chess960-position-card"
      className="flex flex-wrap items-center gap-4 rounded-lg border bg-card p-3"
    >
      <BoardDiagram sp={sp} size={compact ? 96 : 160} className="rounded-sm shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2 font-semibold">
          <span>
            {t("startingPosition")} <span className="tabular-nums">#{sp}</span>
          </span>
          {actions}
        </div>
        {isStandardStart(sp) && (
          <div className="text-sm text-muted-foreground">{t("standardPositionHint")}</div>
        )}
        {!compact && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <code className="break-all font-mono text-xs">{fen}</code>
            <CopyFenButton fen={fen} />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Small per-row "SP 374" chip for GAME mode rows. `actions` hosts the
 * per-game override trigger on arbiter surfaces.
 */
export function Chess960SpChip({ sp, actions }: { sp: number; actions?: ReactNode }) {
  const t = useTranslations("chess960");
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
      {t("spShort", { sp })}
      {actions}
    </span>
  );
}
