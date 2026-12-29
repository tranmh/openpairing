"use client";

import { useTranslations } from "next-intl";
import { buildKoRoundLabel } from "@/lib/knockout";
import { FillRandomButton } from "./fill-random-button";
import { canFillRandom } from "./fill-random-logic";
import type { KoRoundInfo } from "./ko-bracket-logic";

/**
 * KnockoutView's toolbar: one tab per round (its bracket label) and the
 * actions on the round on show — fill with random results (test copy),
 * reopen, delete, edit matches — then a round made by hand, the pairing
 * preview and generation (or the stage's close action in its place).
 */
export function KoRoundToolbar({
  tournamentId,
  rounds,
  selectedRoundId,
  selectedRound,
  totalKoRounds,
  isTeam,
  isTestCopy,
  readOnly,
  stageAction,
  generationSuppressed,
  canGenerateNext,
  canReopenSelected,
  canDeleteSelected,
  canEditSelected,
  canCreateManual,
  creatingManual,
  generating,
  busy,
  onSelectRound,
  onFilled,
  onReopenRound,
  onDeleteRound,
  onEditMatches,
  onCreateManual,
  onPreview,
  onGenerate,
}: {
  tournamentId: string;
  rounds: readonly KoRoundInfo[];
  selectedRoundId: string | null;
  selectedRound: KoRoundInfo | null | undefined;
  totalKoRounds: number;
  isTeam: boolean;
  isTestCopy: boolean;
  readOnly: boolean;
  /** The stage's close action, in place of generation (multi-stage). */
  stageAction?: React.ReactNode;
  generationSuppressed: boolean;
  canGenerateNext: boolean;
  canReopenSelected: boolean;
  canDeleteSelected: boolean;
  canEditSelected: boolean;
  canCreateManual: boolean;
  creatingManual: boolean;
  /** A generation runs. */
  generating: boolean;
  /** A reopen or a deletion runs. */
  busy: boolean;
  onSelectRound: (roundId: string) => void;
  onFilled: () => void;
  onReopenRound: () => unknown;
  onDeleteRound: () => unknown;
  /** Opens the match editor on the round on show (`selectedRound`). */
  onEditMatches: (round: KoRoundInfo) => unknown;
  onCreateManual: () => void;
  onPreview: () => void;
  onGenerate: () => unknown;
}) {
  const t = useTranslations("pairing");
  const tk = useTranslations("knockout");

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {rounds.map((r) => (
          <button
            key={r.id}
            type="button"
            className={selectedRoundId === r.id ? "bg-btn acc sm" : "bg-btn ghost sm"}
            aria-pressed={selectedRoundId === r.id}
            onClick={() => onSelectRound(r.id)}
          >
            {buildKoRoundLabel(
              {
                koBracketType: r.koBracketType ?? null,
                koRoundIndex: r.koRoundIndex ?? 0,
                koTiebreakStage: r.koTiebreakStage ?? null,
              },
              totalKoRounds,
              tk,
            )}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {!isTeam && selectedRound && canFillRandom({ isTestCopy, readOnly, status: selectedRound.status }) && (
          <FillRandomButton
            tournamentId={tournamentId}
            roundNumber={selectedRound.roundNumber}
            onFilled={onFilled}
          />
        )}
        {canReopenSelected && (
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => void onReopenRound()}
            disabled={busy}
            data-testid="ko-reopen-round"
          >
            {t("reopenRound")}
          </button>
        )}
        {canDeleteSelected && (
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => void onDeleteRound()}
            disabled={busy}
            data-testid="ko-delete-round"
          >
            {t("deleteRound")}
          </button>
        )}
        {canEditSelected && selectedRound && (
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => void onEditMatches(selectedRound)}
            data-testid="ko-edit-pairings"
          >
            {t("manualRound.editMatches")}
          </button>
        )}
        {!stageAction && !generationSuppressed && !readOnly && (
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={onCreateManual}
            disabled={!canCreateManual || creatingManual || generating}
            title={t("manualRound.createHint")}
            data-testid="create-manual-round"
          >
            {creatingManual ? t("generating") : t("manualRound.create")}
          </button>
        )}
        {/* Pairing preview (docs/plans/arbiter-flexibility.md, Phase 5). */}
        {!stageAction && !generationSuppressed && !readOnly && canGenerateNext && (
          <button
            type="button"
            className="bg-btn ghost sm"
            onClick={() => onPreview()}
            disabled={generating}
            data-testid="preview-next-round"
          >
            {t("preview.open")}
          </button>
        )}
        {stageAction ??
          (!generationSuppressed && !readOnly && canGenerateNext && (
            <button
              type="button"
              className="bg-btn acc"
              onClick={() => onGenerate()}
              disabled={generating}
            >
              {generating
                ? t("generating")
                : rounds.length === 0
                  ? t("generateFirstRound")
                  : t("generateNextRound")}
            </button>
          ))}
      </div>
    </div>
  );
}

/**
 * Double elimination: the bracket side a round made by hand belongs to
 * (docs/plans/arbiter-flexibility.md, Phase 2).
 */
export function KoSidePicker({
  onPick,
  onCancel,
}: {
  onPick: (bracket: "WINNER" | "LOSER") => unknown;
  onCancel: () => void;
}) {
  const t = useTranslations("pairing");

  return (
    <div
      role="group"
      aria-labelledby="ko-side-picker-title"
      className="bg-panel"
      style={{ padding: "10px 14px", display: "grid", gap: 8 }}
      data-testid="ko-side-picker"
    >
      <p id="ko-side-picker-title" style={{ fontSize: 13, fontWeight: 600 }}>
        {t("manualRound.pickSide")}
      </p>
      <p style={{ fontSize: 12, color: "var(--bg-muted)" }}>{t("manualRound.pickSideHint")}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <button type="button" className="bg-btn ghost sm" onClick={() => void onPick("WINNER")}>
          {t("manualRound.winnerSide")}
        </button>
        <button type="button" className="bg-btn ghost sm" onClick={() => void onPick("LOSER")}>
          {t("manualRound.loserSide")}
        </button>
        <button type="button" className="bg-btn ghost sm" onClick={() => onCancel()}>
          {t("teamEditor.cancel")}
        </button>
      </div>
    </div>
  );
}

/** The bracket / list switch, styled as Board Grid tabs. */
export function KoViewTabs({
  view,
  onViewChange,
}: {
  view: "bracket" | "list";
  onViewChange: (view: "bracket" | "list") => void;
}) {
  const t = useTranslations("pairing");

  return (
    <div
      className="bg-tabs"
      role="tablist"
      aria-label={t("bracketView")}
      style={{ padding: 0, background: "transparent" }}
    >
      <button
        type="button"
        role="tab"
        aria-selected={view === "bracket"}
        className={`t${view === "bracket" ? " on" : ""}`}
        onClick={() => onViewChange("bracket")}
      >
        {t("bracketView")}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={view === "list"}
        className={`t${view === "list" ? " on" : ""}`}
        onClick={() => onViewChange("list")}
      >
        {t("listView")}
      </button>
    </div>
  );
}
