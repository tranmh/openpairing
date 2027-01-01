"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MatchTable } from "@/components/knockout/match-table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MatchView } from "@/lib/knockout/match-view";
import { nextOpenCell } from "@/lib/knockout/match-view";
import type { KoPairingData } from "./ko-bracket-logic";
import { KoMatchList, type KoMatchActions } from "./ko-match-list";

/**
 * One match opened from the bracket: its table, the entry of its games (the
 * same list as the round's), and who has White in an Armageddon — the arbiter
 * says so before the game. Without `actions` it only shows the match.
 */
export function KoMatchDialog({
  match,
  onClose,
  ...list
}: {
  match: MatchView | null;
  onClose: () => void;
  pairingOf: (pairingId: string) => KoPairingData | undefined;
  roundStatus: (roundNumber: number) => string | undefined;
  chess960Game: boolean;
  actions?: KoMatchActions;
  notes?: Readonly<Record<string, ReactNode>>;
  bidding?: (pairingId: string) => boolean;
}) {
  const t = useTranslations("knockout");
  const tc = useTranslations("common");
  const next = match && nextOpenCell(match);
  const armageddon = next?.stage === "ARMAGEDDON" ? next : null;
  const winner = match?.winnerId ? (match.a?.id === match.winnerId ? match.a : match.b) : null;
  const { actions } = list;
  return (
    <Dialog open={match !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        {match && (
          <>
            <DialogHeader>
              <DialogTitle>{`${match.a?.name ?? "–"} – ${match.b?.name ?? "–"}`}</DialogTitle>
              <DialogDescription>
                {winner
                  ? t("tiedMatch.playerWins", { name: winner.name })
                  : match.status === "level"
                    ? t("entry.level")
                    : `${tc("board")} ${match.board ?? "–"}`}
              </DialogDescription>
            </DialogHeader>
            {match.cells.length > 0 && <MatchTable match={match} />}
            {armageddon && actions?.swapArmageddon && !list.bidding?.(armageddon.pairingId) && (
              <fieldset style={{ border: "1px solid var(--bg-rule)", padding: "8px 12px" }}>
                <legend style={{ fontSize: "0.8125rem", fontWeight: 600, padding: "0 4px" }}>{t("entry.armageddonWhite")}</legend>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {[match.a, match.b].map((side, i) => {
                    const hasWhite = armageddon.aIsWhite === (i === 0);
                    return (
                      <button
                        key={side!.id}
                        type="button"
                        className={hasWhite ? "bg-btn acc sm" : "bg-btn ghost sm"}
                        aria-pressed={hasWhite}
                        onClick={() => {
                          if (!hasWhite) void actions.swapArmageddon?.(armageddon.roundNumber, armageddon.pairingId);
                        }}
                      >
                        {side!.name}
                      </button>
                    );
                  })}
                </div>
                <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 6 }}>{t("entry.armageddonHint")}</p>
              </fieldset>
            )}
            <KoMatchList matches={[match]} {...list} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
