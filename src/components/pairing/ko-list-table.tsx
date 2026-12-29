"use client";

import { useTranslations } from "next-intl";
import { Chess960SpChip } from "@/components/chess960/position-block";
import { PositionOverrideDialog } from "@/components/chess960/position-override-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { buildKoRoundLabel } from "@/lib/knockout";
import {
  RESULT_OPTIONS,
  RESULT_OPTIONS_AS_ITEMS,
  getResultLabel,
} from "@/lib/pairing/result-display";
import type { Chess960Config } from "./pairing-types";
import type { KoPairingData, KoRoundInfo } from "./ko-bracket-logic";

/**
 * KnockoutView's list view of the round on show (players; KNOCKOUT_TEAM
 * shows the embedded team view instead): one row per game, a match's games
 * grouped by slot, the result select while the round is open and the viewer
 * may edit, the Chess960 chip and override per game in GAME mode.
 */
export function KoListTable({
  tournamentId,
  rounds,
  selectedRoundId,
  selectedRound,
  selectedPairings,
  totalKoRounds,
  isTeam,
  readOnly,
  koGamesPerMatch,
  chess960,
  onResultChange,
  onPositionUpdated,
}: {
  tournamentId: string;
  rounds: readonly KoRoundInfo[];
  selectedRoundId: string | null;
  selectedRound: KoRoundInfo | null | undefined;
  selectedPairings: readonly KoPairingData[];
  totalKoRounds: number;
  isTeam: boolean;
  readOnly: boolean;
  koGamesPerMatch: number;
  chess960: Chess960Config | null;
  onResultChange: (pairingId: string, result: string) => unknown;
  /** A game's Chess960 position was changed. */
  onPositionUpdated: () => void;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const tk = useTranslations("knockout");

  return (
    <div className="bg-form-card" style={{ marginBottom: 0 }}>
      <h4>
        {selectedRoundId
          ? (() => {
              const r = rounds.find((r) => r.id === selectedRoundId);
              if (!r) return t("pairings");
              return buildKoRoundLabel(
                {
                  koBracketType: r.koBracketType ?? null,
                  koRoundIndex: r.koRoundIndex ?? 0,
                  koTiebreakStage: r.koTiebreakStage ?? null,
                },
                totalKoRounds,
                tk,
              );
            })()
          : t("pairings")}
      </h4>
      {selectedPairings.length > 0 ? (
        <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
          <table className="bg-table">
            <thead>
              <tr>
                <th className="rank">#</th>
                <th>{isTeam ? tc("home") : t("white")}</th>
                <th className="center">{t("result")}</th>
                <th>{isTeam ? tc("away") : t("black")}</th>
              </tr>
            </thead>
            <tbody>
              {selectedPairings.map((p, idx) => {
                const isBye = !p.blackPlayer;
                const isRoundCompleted = selectedRound?.status === "COMPLETED";
                const prev = idx > 0 ? selectedPairings[idx - 1] : null;
                const isNewMatch =
                  p.koBracketSlot !== null &&
                  (prev === null || prev.koBracketSlot !== p.koBracketSlot);
                return (
                  <tr
                    key={p.id}
                    style={
                      isNewMatch && idx > 0
                        ? { borderTop: "2px solid var(--bg-rule)" }
                        : undefined
                    }
                  >
                    <td className="num" style={{ whiteSpace: "nowrap" }}>
                      {p.koMatchNumber !== null && p.koBracketSlot !== null ? (
                        <span className="mono" style={{ color: "var(--bg-muted)", fontSize: 11 }}>
                          {tk("matchLabel", {
                            match: p.koBracketSlot,
                            game: p.koMatchNumber,
                            total: koGamesPerMatch,
                          })}
                        </span>
                      ) : (
                        p.boardNumber
                      )}
                      {chess960?.mode === "GAME" && !isBye && p.chess960Sp != null && (
                        <span style={{ marginLeft: 6, display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Chess960SpChip sp={p.chess960Sp} />
                          {!isRoundCompleted && !readOnly && (
                            <PositionOverrideDialog
                              tournamentId={tournamentId}
                              roundNumber={selectedRound?.roundNumber ?? 0}
                              pairingId={p.id}
                              currentSp={p.chess960Sp}
                              onUpdated={() => onPositionUpdated()}
                            />
                          )}
                        </span>
                      )}
                    </td>
                    <td style={{ fontWeight: 500 }}>{p.whitePlayer?.name ?? t("bye")}</td>
                    <td className="center">
                      {isBye ? (
                        <span className="num" style={{ color: "var(--bg-muted)" }}>
                          {getResultLabel(p.result)}
                        </span>
                      ) : isTeam || readOnly ? (
                        <span className="num">
                          {getResultLabel(p.result)}
                        </span>
                      ) : (
                        <Select
                          value={p.result}
                          onValueChange={(value) => value && onResultChange(p.id, value)}
                          disabled={isRoundCompleted}
                          items={RESULT_OPTIONS_AS_ITEMS}
                        >
                          <SelectTrigger className="h-8 w-28 mx-auto">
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
                      )}
                    </td>
                    <td style={{ fontWeight: 500 }}>{p.blackPlayer?.name ?? t("bye")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p style={{ color: "var(--bg-muted)" }}>{t("noPairings")}</p>
      )}
    </div>
  );
}
