"use client";

import { useTranslations } from "next-intl";
import { buildKoRoundLabel, type DoubleElimLabels } from "@/lib/knockout";
import { FillRandomButton } from "./fill-random-button";
import { canFillRandom } from "./fill-random-logic";
import type { KoRoundInfo } from "./ko-bracket-logic";

/**
 * KnockoutView's toolbar: one tab per round with its tiebreaks (its bracket label) and the
 * actions on the round on show — fill with random results (test copy),
 * reopen, delete, edit matches — then a round made by hand, the pairing
 * preview and generation (or the stage's close action in its place).
 */
export function KoRoundToolbar({
  tournamentId,
  rounds,
  tabSuffix = {},
  match,
  extra,
  selectedRoundId,
  editableRounds,
  fillRounds,
  totalKoRounds,
  double,
  isTeam,
  isTestCopy,
  readOnly,
  stageAction,
  generationSuppressed,
  canGenerateNext,
  canReopenSelected,
  canDeleteSelected,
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
  /** A second name of a tab, by its round's id: the match for third place beside the final, the lower bracket's round beside the upper one's. */
  tabSuffix?: Readonly<Record<string, string>>;
  /** A 1-against-1 match: no round tabs, no round made by hand; `over`: decided, `completed`: the tournament is over. */
  match?: { over: boolean; completed: boolean } | null;
  /** Beside the round's actions: the games per round. */
  extra?: React.ReactNode;
  selectedRoundId: string | null;
  /** The rounds of the tab whose matches may be edited. */
  editableRounds: readonly KoRoundInfo[];
  /** The rounds "fill with random results" fills: the open ones of the tab. */
  fillRounds: readonly KoRoundInfo[];
  totalKoRounds: number;
  /** Double elimination: the rounds are named by their bracket. */
  double?: DoubleElimLabels;
  isTeam: boolean;
  isTestCopy: boolean;
  readOnly: boolean;
  /** The stage's close action, in place of generation (multi-stage). */
  stageAction?: React.ReactNode;
  generationSuppressed: boolean;
  canGenerateNext: boolean;
  canReopenSelected: boolean;
  canDeleteSelected: boolean;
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
  /** Opens the match editor on a round on show. */
  onEditMatches: (round: KoRoundInfo) => unknown;
  onCreateManual: () => void;
  onPreview: () => void;
  onGenerate: () => unknown;
}) {
  const t = useTranslations("pairing");
  const tk = useTranslations("knockout");
  const tm = useTranslations("matchFormat");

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
        {!match && rounds.map((r) => (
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
              double,
            )}
            {tabSuffix[r.id] && ` / ${tabSuffix[r.id]}`}
          </button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {extra}
        {!isTeam && fillRounds[0] && canFillRandom({ isTestCopy, readOnly, status: fillRounds[0].status }) && (
          <FillRandomButton
            tournamentId={tournamentId}
            roundNumber={fillRounds[0].roundNumber}
            alongside={fillRounds.slice(1).map((r) => r.roundNumber)}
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
        {editableRounds.map((round) => (
          <button
            key={round.id}
            type="button"
            className="bg-btn ghost sm"
            onClick={() => void onEditMatches(round)}
            data-testid="ko-edit-pairings"
          >
            {t("manualRound.editMatches")}
            {editableRounds.length > 1 &&
              `: ${buildKoRoundLabel({ koBracketType: round.koBracketType ?? null, koRoundIndex: round.koRoundIndex ?? 0, koTiebreakStage: null }, totalKoRounds, tk, double)}`}
          </button>
        ))}
        {!match && !stageAction && !generationSuppressed && !readOnly && (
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
        {!match && !stageAction && !generationSuppressed && !readOnly && canGenerateNext && (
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
          (!generationSuppressed && !readOnly && canGenerateNext && !match?.completed && (
            <button
              type="button"
              className="bg-btn acc"
              onClick={() => onGenerate()}
              disabled={generating}
            >
              {generating
                ? t("generating")
                : match
                  ? tm(rounds.length === 0 ? "start" : match.over ? "finish" : "nextGame")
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
      <p id="ko-side-picker-title" style={{ fontSize: "0.8125rem", fontWeight: 600 }}>
        {t("manualRound.pickSide")}
      </p>
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>{t("manualRound.pickSideHint")}</p>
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
