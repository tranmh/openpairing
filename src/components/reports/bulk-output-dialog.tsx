"use client";

import { useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import type { ReportType } from "@/lib/reports/format";
import { Printer, FileSpreadsheet } from "lucide-react";
import { useTranslations } from "next-intl";
import { PrintConfirmDialog } from "@/components/print/print-confirm-dialog";
import { buildPublicTournamentUrl } from "@/lib/url/public-url";
import { useOrigin } from "@/lib/url/use-origin";
import {
  bulkDialogReportTypes,
  bulkReportCount,
  bulkReportsParam,
  type OutputMode,
} from "./bulk-output-logic";

const REPORT_TYPE_KEYS: Record<string, string> = {
  "starting-rank": "startingRankList",
  "alphabetical": "alphabeticalList",
  "pairings": "pairings",
  "results": "results",
  "standings": "standingsReport",
  "standings-2col": "standings2Col",
  "crosstable": "crosstable",
  "progress": "progressTable",
  "statistics": "statistics",
  "norm-list": "normList",
  "it1": "it1Report",
  "it3": "it3Report",
  "arbiter-report": "arbiterReport",
  "player-cards": "playerCards",
  "name-cards": "nameCards",
  "game-protocols": "gameProtocols",
  "match-protocols": "matchProtocols",
  "prize-list": "prizeList",
  "rating-report": "ratingReport",
  "official-dwz": "officialDwz",
  upsets: "upsets",
  "league-top-scorers": "leagueTopScorers",
  "league-team-season": "leagueTeamSeason",
};

interface BulkOutputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tournamentId: string;
  publicSlugOrId: string;
  completedRounds: number[];
  tournamentType: string;
  ratedFide: boolean;
  /** SUPER_ADMIN viewer (DB role): the DWZ engine test is offered. */
  viewerIsSuperAdmin?: boolean;
  /** The tournament's event is a league season: the league reports are offered (a team division). */
  leagueSeason?: boolean;
}

export function BulkOutputDialog({
  open,
  onOpenChange,
  tournamentId,
  publicSlugOrId,
  completedRounds,
  tournamentType,
  ratedFide,
  viewerIsSuperAdmin,
  leagueSeason,
}: BulkOutputDialogProps) {
  const router = useRouter();
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const [selected, setSelected] = useState<Map<ReportType, number[]>>(
    new Map()
  );
  const [outputMode, setOutputMode] = useState<OutputMode>("print");
  const [printConfirmOpen, setPrintConfirmOpen] = useState(false);

  // Resolve client origin once for the confirm dialog's QR / live URL.
  const origin = useOrigin();
  const liveUrl = origin
    ? buildPublicTournamentUrl(origin, publicSlugOrId)
    : "";

  // Print: what the reports page offers. Excel: only what the Excel export
  // builds for the tournament; a selection it cannot build stays in state
  // for print mode but is neither counted nor sent.
  const availableTypes = useMemo(
    () => bulkDialogReportTypes(outputMode, { tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason }),
    [outputMode, ratedFide, tournamentType, viewerIsSuperAdmin, leagueSeason]
  );

  // Count total reports (each round counts as one for round-specific reports)
  const reportCount = useMemo(
    () => bulkReportCount(selected, availableTypes),
    [selected, availableTypes]
  );

  const toggleReport = useCallback(
    (key: ReportType, roundSpecific: boolean) => {
      setSelected((prev) => {
        const next = new Map(prev);
        if (next.has(key)) {
          next.delete(key);
        } else {
          // Auto-select all completed rounds for round-specific reports
          next.set(key, roundSpecific ? [...completedRounds] : []);
        }
        return next;
      });
    },
    [completedRounds]
  );

  const toggleRound = useCallback((key: ReportType, round: number) => {
    setSelected((prev) => {
      const next = new Map(prev);
      const rounds = next.get(key) ?? [];
      if (rounds.includes(round)) {
        const updated = rounds.filter((r) => r !== round);
        if (updated.length === 0) {
          next.delete(key);
        } else {
          next.set(key, updated);
        }
      } else {
        next.set(key, [...rounds, round].sort((a, b) => a - b));
      }
      return next;
    });
  }, []);

  const toggleAllRounds = useCallback(
    (key: ReportType) => {
      setSelected((prev) => {
        const next = new Map(prev);
        const current = next.get(key) ?? [];
        if (current.length === completedRounds.length) {
          // All selected -> deselect all (remove report entirely)
          next.delete(key);
        } else {
          // Select all rounds
          next.set(key, [...completedRounds]);
        }
        return next;
      });
    },
    [completedRounds]
  );

  function buildReportsParam(): string {
    return bulkReportsParam(selected, availableTypes);
  }

  function navigateToBulkPrint() {
    const reportsParam = buildReportsParam();
    router.push(
      `/tournaments/${tournamentId}/reports?bulk=true&reports=${encodeURIComponent(reportsParam)}`
    );
    onOpenChange(false);
  }

  function handleGenerate() {
    const reportsParam = buildReportsParam();
    if (!reportsParam) return;

    if (outputMode === "print") {
      // Discourage printing — show the live URL + QR before navigating to the
      // multi-report bulk print page.
      setPrintConfirmOpen(true);
      return;
    }
    window.location.href = `/api/tournaments/${tournamentId}/export/excel?bulk=true&reports=${encodeURIComponent(reportsParam)}`;
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("bulkOutput")}</DialogTitle>
          <DialogDescription>
            {t("selectReports")}
          </DialogDescription>
        </DialogHeader>

        {/* Report checklist */}
        <div className="space-y-3">
          {availableTypes.map((rt) => {
            const isChecked = selected.has(rt.key);
            const selectedRounds = selected.get(rt.key) ?? [];

            return (
              <div key={rt.key} className="space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={isChecked}
                    onCheckedChange={() =>
                      toggleReport(rt.key, rt.roundSpecific)
                    }
                  />
                  <span className="text-sm">{t(REPORT_TYPE_KEYS[rt.key] ?? rt.key)}</span>
                </label>

                {/* Round selectors for round-specific reports when checked */}
                {rt.roundSpecific && isChecked && completedRounds.length > 0 && (
                  <div className="ml-6 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleAllRounds(rt.key)}
                      className={`px-2 py-0.5 text-xs rounded border transition-colors ${
                        selectedRounds.length === completedRounds.length
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background border-border hover:bg-muted"
                      }`}
                    >
                      {tc("all")}
                    </button>
                    {completedRounds.map((round) => (
                      <button
                        key={round}
                        type="button"
                        onClick={() => toggleRound(rt.key, round)}
                        className={`min-w-[2rem] px-1.5 py-0.5 text-xs rounded border transition-colors ${
                          selectedRounds.includes(round)
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background border-border hover:bg-muted"
                        }`}
                      >
                        {round}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Output format toggle */}
        <div className="grid grid-cols-2 gap-2 pt-2">
          <button
            type="button"
            onClick={() => setOutputMode("print")}
            className={`flex items-center justify-center gap-2 rounded-lg border p-3 text-sm transition-colors ${
              outputMode === "print"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border hover:bg-muted"
            }`}
          >
            <Printer className="h-4 w-4" />
            {t("printPdf")}
          </button>
          <button
            type="button"
            onClick={() => setOutputMode("excel")}
            className={`flex items-center justify-center gap-2 rounded-lg border p-3 text-sm transition-colors ${
              outputMode === "excel"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border hover:bg-muted"
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            {t("excel")}
          </button>
        </div>

        <DialogFooter>
          <Button
            onClick={handleGenerate}
            disabled={reportCount === 0}
          >
            {reportCount > 0 ? t("generateCount", { count: reportCount }) : tc("generate")}
          </Button>
        </DialogFooter>
      </DialogContent>

      <PrintConfirmDialog
        open={printConfirmOpen}
        onOpenChange={setPrintConfirmOpen}
        liveUrl={liveUrl}
        onContinue={navigateToBulkPrint}
      />
    </Dialog>
  );
}
