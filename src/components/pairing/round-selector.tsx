"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { roundChipClass } from "@/components/board-grid/round-chips";
import { isSystem } from "@/lib/tournament-types";
import type { RoundSummary } from "./pairing-types";
import { roundSystemLabels } from "./round-logic";
import type { useChecklist } from "./use-checklist";

/**
 * PairingsView's round chips, the generate / pair-manually buttons (or the
 * multi-stage close CTA that replaces them) and the checklist toggle.
 */
export function RoundSelector({
  rounds,
  selectedRound,
  setSelectedRound,
  checklist,
  roundLabels,
  scheduleMap,
  stageAction,
  generationSuppressed,
  readOnly,
  tournamentType,
  rrMode,
  canGenerateNext,
  canCreateManual,
  generating,
  handleGenerateRound,
  handleGenerateManualRound,
  handlePreviewRound,
}: {
  rounds: RoundSummary[];
  selectedRound: number | null;
  setSelectedRound: (roundNumber: number) => void;
  checklist: ReturnType<typeof useChecklist>;
  roundLabels?: Record<number, string>;
  scheduleMap?: Record<number, string>;
  stageAction?: React.ReactNode;
  generationSuppressed: boolean;
  readOnly: boolean;
  tournamentType: string;
  rrMode: string;
  canGenerateNext: boolean;
  /** A round made by hand may be created now (readiness: every block it meets is acceptable). */
  canCreateManual?: boolean;
  generating: boolean;
  handleGenerateRound: () => Promise<void>;
  handleGenerateManualRound: () => Promise<void>;
  /** "Preview next round" (Phase 5); absent → no button. */
  handlePreviewRound?: () => void;
}) {
  const t = useTranslations("pairing");
  const tc = useTranslations("common");
  const tType = useTranslations("tournamentType");
  const format = useFormat();
  // Which system paired each round, once rounds of several systems are listed
  // (a tournament converted mid-event).
  const systems = roundSystemLabels(rounds);

  return (
      <div
        className="print:hidden"
        style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
      >
        <div className="bg-rounds">
          {rounds.map((r) => (
            <button
              key={r.roundNumber}
              type="button"
              className={roundChipClass({
                selected: selectedRound === r.roundNumber,
                status: r.status,
              })}
              aria-pressed={selectedRound === r.roundNumber}
              onClick={() => {
                setSelectedRound(r.roundNumber);
                checklist.closeChecklist();
              }}
              style={{
                width: "auto",
                minWidth: 34,
                padding: "0 8px",
                flexDirection: "column",
                lineHeight: 1.1,
              }}
            >
              <span>
                {roundLabels ? (
                  <>{roundLabels[r.roundNumber] ?? `${tc("round")} ${r.roundNumber}`}</>
                ) : (
                  <>
                    {tc("round")} {r.roundNumber}
                  </>
                )}
                {r.status === "COMPLETED" && (
                  <span style={{ marginLeft: 4, fontSize: "0.6875rem" }}>&#10003;</span>
                )}
              </span>
              {systems[r.roundNumber] && (
                <span style={{ fontSize: "0.5625rem", opacity: 0.8 }} data-testid="round-pairing-system">
                  {tType(systems[r.roundNumber])}
                </span>
              )}
              {scheduleMap?.[r.roundNumber] && (
                <span style={{ fontSize: "0.5625rem", opacity: 0.7 }}>
                  {format.instantDayMonth(scheduleMap[r.roundNumber])}
                </span>
              )}
            </button>
          ))}
        </div>
        {stageAction ?? (generationSuppressed ? null : (
          <>
            {!readOnly && (!isSystem(tournamentType, "ROUND_ROBIN") || rrMode === "manual") && (
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={() => handleGenerateRound()}
                disabled={!canGenerateNext || generating}
              >
                {generating ? tc("generating") : t("nextRound")}
              </button>
            )}
            {/* Pairing preview (docs/plans/arbiter-flexibility.md, Phase 5):
                the next round as it would be, nothing written. */}
            {!readOnly && handlePreviewRound && (!isSystem(tournamentType, "ROUND_ROBIN") || rrMode === "manual") && (
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={handlePreviewRound}
                disabled={!canGenerateNext || generating}
                data-testid="preview-next-round"
              >
                {t("preview.open")}
              </button>
            )}
            {/* A round made by hand, for every system of this view
                (docs/plans/arbiter-flexibility.md, Phase 2). */}
            {!readOnly && (
              <button
                type="button"
                className="bg-btn ghost sm"
                onClick={() => handleGenerateManualRound()}
                disabled={!(canCreateManual ?? canGenerateNext) || generating}
                title={isSystem(tournamentType, "SWISS") ? t("pairManuallyHint") : t("manualRound.createHint")}
                data-testid="create-manual-round"
              >
                {t("pairManually")}
              </button>
            )}
          </>
        ))}
        {rounds.length > 0 && (
          <button
            type="button"
            className={checklist.showChecklist ? "bg-btn acc sm" : "bg-btn ghost sm"}
            onClick={checklist.toggleChecklist}
          >
            {t("checklist")}
          </button>
        )}
      </div>
  );
}
