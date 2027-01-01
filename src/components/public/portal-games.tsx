"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { PortalResultDispute } from "@/components/public/portal-result-dispute";
import type { GameResult } from "@/generated/prisma/client";
import { getPairingResultLabel } from "@/lib/pairing/result-display";
import { apiFetch } from "@/lib/client/api-fetch";

interface Pairing {
  id: string;
  boardNumber: number;
  result: string;
  /** The single games of a Swiss encounter, entered by the arbiter. */
  encounterResults?: unknown;
  whitePlayer: { id: string; name: string };
  blackPlayer: { id: string; name: string } | null;
  resultSubmissions: Array<{
    id: string;
    claimedResult: string;
    status: string;
    submittedForPlayerId: string;
  }>;
}

interface PortalGamesProps {
  slugOrId: string;
  pairings: Pairing[];
  playerIds: string[];
  resultEntryMode: string;
  /**
   * Online play (docs/plans/online-play.md): the game produces the result,
   * so neither submission nor confirmation is offered (the routes answer
   * 409 ONLINE_PLAY_RESULTS).
   */
  onlinePlay?: boolean;
  /** A round of encounters: results come from the arbiter, game by game (the routes answer 409 ENCOUNTER_PLAYER_RESULTS). */
  encounters?: boolean;
  roundStatus: string;
  onUpdate: () => void;
}

// Subset of pairing/result-display RESULT_DISPLAY (same 4 values, other 7 keys missing, no fallback of its own).
const resultLabels: Record<string, string> = {
  WHITE_WIN: "1 - 0",
  BLACK_WIN: "0 - 1",
  DRAW: "½ - ½",
  NOT_PLAYED: "—",
};

const submissionStatusClass: Record<string, string> = {
  PENDING: "bg-tag warn",
  CONFIRMED: "bg-tag ok",
  DISPUTED: "bg-tag err",
  APPROVED: "bg-tag ok",
};

export function PortalGames({
  slugOrId,
  pairings,
  playerIds,
  resultEntryMode,
  onlinePlay = false,
  encounters = false,
  roundStatus,
  onUpdate,
}: PortalGamesProps) {
  const t = useTranslations("portalGames");
  const tc = useTranslations("common");

  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  async function submitResult(
    pairingId: string,
    playerId: string,
    claimedResult: string
  ) {
    setLoadingAction(`${pairingId}-${claimedResult}`);
    try {
      const res = await apiFetch(
        `/api/public/tournaments/${slugOrId}/results`,
        {
          method: "POST",
          body: { pairingId, playerId, claimedResult },
          parse: "none",
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        toast.error(res.error || t("failedSubmit"));
        return;
      }

      toast.success(t("resultSubmitted"));
      onUpdate();
    } catch {
      toast.error(t("failedSubmit"));
    } finally {
      setLoadingAction(null);
    }
  }

  async function confirmResult(submissionId: string) {
    setLoadingAction(`confirm-${submissionId}`);
    try {
      const res = await apiFetch(
        `/api/public/tournaments/${slugOrId}/results/confirm`,
        {
          method: "POST",
          body: { resultSubmissionId: submissionId },
          parse: "none",
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        toast.error(res.error || t("failedConfirm"));
        return;
      }

      toast.success(t("resultConfirmed"));
      onUpdate();
    } catch {
      toast.error(t("failedConfirm"));
    } finally {
      setLoadingAction(null);
    }
  }

  async function disputeResult(submissionId: string) {
    setLoadingAction(`dispute-${submissionId}`);
    try {
      const res = await apiFetch(
        `/api/public/tournaments/${slugOrId}/results/dispute`,
        {
          method: "POST",
          body: { resultSubmissionId: submissionId },
          parse: "none",
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        toast.error(res.error || t("failedDispute"));
        return;
      }

      toast.success(t("resultDisputed"));
      onUpdate();
    } catch {
      toast.error(t("failedDispute"));
    } finally {
      setLoadingAction(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {pairings.map((pairing) => {
        const myPlayerId = playerIds.find(
          (id) =>
            id === pairing.whitePlayer.id ||
            id === pairing.blackPlayer?.id
        );
        if (!myPlayerId) return null;

        const isBye = !pairing.blackPlayer;
        const hasResult = pairing.result !== "NOT_PLAYED";
        const canSubmit =
          !onlinePlay && !encounters && !isBye && !hasResult && roundStatus !== "COMPLETED";

        const mySubmission = pairing.resultSubmissions.find(
          (s) => s.submittedForPlayerId === myPlayerId
        );
        const opponentSubmission = pairing.resultSubmissions.find(
          (s) => s.submittedForPlayerId !== myPlayerId
        );

        const isWhite = myPlayerId === pairing.whitePlayer.id;
        const opponentName = isWhite
          ? pairing.blackPlayer?.name || "BYE"
          : pairing.whitePlayer.name;

        return (
          <div
            key={pairing.id}
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--bg-rule)",
              padding: 14,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div>
                <span
                  style={{
                    fontSize: "0.6875rem",
                    color: "var(--bg-muted)",
                    letterSpacing: ".06em",
                    textTransform: "uppercase",
                  }}
                >
                  {t("boardLabel", {
                    board: pairing.boardNumber,
                    color: isWhite ? tc("white") : tc("black"),
                  })}
                </span>
                <div style={{ fontWeight: 500, marginTop: 2 }}>
                  {t("vs", { opponent: opponentName })}
                </div>
              </div>
              {hasResult && (
                <span
                  className="mono"
                  style={{
                    fontSize: "1rem",
                    fontWeight: 600,
                    padding: "4px 10px",
                    border: "1px solid var(--bg-rule2)",
                  }}
                >
                  {getPairingResultLabel(pairing)}
                </span>
              )}
            </div>

            {opponentSubmission &&
              opponentSubmission.status === "PENDING" &&
              resultEntryMode === "BOTH_CONFIRM" &&
              !onlinePlay && (
                <div
                  style={{
                    background: "var(--bg-bg2)",
                    border: "1px solid var(--bg-warn)",
                    padding: 12,
                  }}
                >
                  <p style={{ fontSize: "0.8125rem" }}>
                    {t("opponentClaims", {
                      result: resultLabels[opponentSubmission.claimedResult],
                    })}
                  </p>
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <button
                      type="button"
                      className="bg-btn acc sm"
                      onClick={() => confirmResult(opponentSubmission.id)}
                      disabled={loadingAction !== null}
                    >
                      {tc("confirm")}
                    </button>
                    <button
                      type="button"
                      className="bg-btn danger sm"
                      onClick={() => disputeResult(opponentSubmission.id)}
                      disabled={loadingAction !== null}
                    >
                      {t("dispute")}
                    </button>
                  </div>
                </div>
              )}

            {mySubmission && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: "0.8125rem",
                }}
              >
                <span>{t("yourSubmission")}</span>
                <span className={submissionStatusClass[mySubmission.status] || "bg-tag muted"}>
                  {mySubmission.status}
                </span>
                <span className="mono">
                  {resultLabels[mySubmission.claimedResult]}
                </span>
              </div>
            )}

            {hasResult &&
              roundStatus !== "COMPLETED" &&
              !isBye &&
              myPlayerId && (
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <PortalResultDispute
                    slugOrId={slugOrId}
                    pairingId={pairing.id}
                    raisedByPlayerId={myPlayerId}
                    currentResult={pairing.result as GameResult}
                    onDisputed={onUpdate}
                  />
                </div>
              )}

            {onlinePlay && !hasResult && !isBye && (
              <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }} data-testid="portal-online-result-note">
                {t("onlineResultNote")}
              </p>
            )}

            {encounters && !hasResult && !isBye && (
              <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }} data-testid="portal-encounter-result-note">
                {t("encounterResultNote")}
                {pairing.encounterResults != null && ` ${getPairingResultLabel(pairing)}`}
              </p>
            )}

            {canSubmit && !hasResult && !mySubmission && !isBye && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => submitResult(pairing.id, myPlayerId, "WHITE_WIN")}
                  disabled={loadingAction !== null}
                >
                  {isWhite ? t("iWon") : t("opponentWon")}
                </button>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => submitResult(pairing.id, myPlayerId, "DRAW")}
                  disabled={loadingAction !== null}
                >
                  {t("draw")}
                </button>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => submitResult(pairing.id, myPlayerId, "BLACK_WIN")}
                  disabled={loadingAction !== null}
                >
                  {isWhite ? t("opponentWon") : t("iWon")}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
