"use client";

import { useState } from "react";
import { hrefWithGroup } from "@/lib/wam/group-href";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ReportType } from "@/lib/reports/format";
import { availableReportTypes } from "@/lib/reports/availability";
import {
  OFFICIAL_DWZ_ALGORITHMS,
  parseOfficialDwzAlgorithm,
} from "@/lib/dwz/official/evaluate-tournament";
import { hasExcelExport } from "@/lib/reports/excel-support";
import { Download, Settings, Layers } from "lucide-react";
import { useTranslations } from "next-intl";
import { isCustomizable } from "@/lib/reports/column-defaults";
import { LayoutConfigSheet } from "./layout-config-sheet";
import { BulkOutputDialog } from "./bulk-output-dialog";
import { PrintButton } from "@/components/print/print-button";
import { SectionHelp } from "@/components/ui/section-help";
import { HelpHint } from "@/components/ui/help-hint";
import { buildPublicTournamentUrl } from "@/lib/url/public-url";
import { useOrigin } from "@/lib/url/use-origin";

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

interface ReportToolbarProps {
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

export function ReportToolbar({
  tournamentId,
  publicSlugOrId,
  completedRounds,
  tournamentType,
  ratedFide,
  viewerIsSuperAdmin,
  leagueSeason,
}: ReportToolbarProps) {
  const t = useTranslations("reports");
  const th = useTranslations("arbiterHelp");
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentType = (searchParams.get("type") ?? "starting-rank") as ReportType;
  const currentRound = searchParams.get("round");

  // Resolve origin on the client only — avoids SSR / hydration mismatch and
  // keeps the URL correct across dev / staging / prod without env wiring.
  const origin = useOrigin();
  const liveUrl = origin
    ? buildPublicTournamentUrl(origin, publicSlugOrId)
    : "";

  const availableTypes = availableReportTypes({ tournamentType, ratedFide, viewerIsSuperAdmin, leagueSeason });
  const algorithm = parseOfficialDwzAlgorithm(searchParams.get("algorithm"));

  const currentReportDef = availableTypes.find((r) => r.key === currentType);
  const isRoundSpecific = currentReportDef?.roundSpecific ?? false;

  function handleTypeChange(newType: string | null) {
    if (!newType) return;
    const params = new URLSearchParams();
    params.set("type", newType);
    const def = availableTypes.find((r) => r.key === newType);
    if (def?.roundSpecific && completedRounds.length > 0) {
      params.set("round", String(currentRound ?? completedRounds[completedRounds.length - 1]));
    }
    router.push(hrefWithGroup(`/tournaments/${tournamentId}/reports?${params.toString()}`, searchParams.get("group")));
  }

  function handleDownloadExcel() {
    const params = new URLSearchParams();
    params.set("type", currentType);
    if (isRoundSpecific && currentRound) {
      params.set("round", currentRound);
    }
    window.location.href = `/api/tournaments/${tournamentId}/export/excel?${params.toString()}`;
  }

  function handleAlgorithmChange(newAlgorithm: string | null) {
    if (!newAlgorithm) return;
    const params = new URLSearchParams();
    params.set("type", currentType);
    params.set("algorithm", parseOfficialDwzAlgorithm(newAlgorithm));
    router.push(hrefWithGroup(`/tournaments/${tournamentId}/reports?${params.toString()}`, searchParams.get("group")));
  }

  function handleRoundChange(newRound: string | null) {
    if (!newRound) return;
    const params = new URLSearchParams();
    params.set("type", currentType);
    params.set("round", newRound);
    router.push(hrefWithGroup(`/tournaments/${tournamentId}/reports?${params.toString()}`, searchParams.get("group")));
  }

  return (
    <>
      <SectionHelp text={th("reports.section")} className="print:hidden" />
      {/* Wraps on a phone (altbach-day FINDING-37). */}
      <div className="report-toolbar flex flex-wrap items-center gap-x-4 gap-y-2 mb-6 pb-4 border-b">
        <Link
          href={`/tournaments/${tournamentId}`}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          &larr; {t("backToTournament")}
        </Link>

        <span className="inline-flex min-w-0 max-w-full items-center gap-1">
          <Select value={currentType} onValueChange={handleTypeChange} items={Object.fromEntries(availableTypes.map((rt) => [rt.key, t(REPORT_TYPE_KEYS[rt.key] ?? rt.key)]))}>
            <SelectTrigger className="w-[220px] max-w-full" aria-label={t("reportTypeLabel")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {availableTypes.map((rt) => (
                <SelectItem key={rt.key} value={rt.key}>
                  {t(REPORT_TYPE_KEYS[rt.key] ?? rt.key)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <HelpHint text={th("reports.reportType")} />
        </span>

        {isRoundSpecific && completedRounds.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <Select
              value={currentRound ?? String(completedRounds[completedRounds.length - 1])}
              onValueChange={handleRoundChange}
              items={Object.fromEntries(completedRounds.map((r) => [String(r), t("roundLabel", { round: r })]))}
            >
              <SelectTrigger className="w-[140px]" aria-label={t("roundSelectLabel")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {completedRounds.map((r) => (
                  <SelectItem key={r} value={String(r)}>
                    {t("roundLabel", { round: r })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <HelpHint text={th("reports.roundSelector")} />
          </span>
        )}

        {currentType === "official-dwz" && currentReportDef && (
          <Select
            value={algorithm}
            onValueChange={handleAlgorithmChange}
            items={{
              botwinnik: t("officialDwzAlgorithmBotwinnik"),
              aljechin: t("officialDwzAlgorithmAljechin"),
            }}
          >
            <SelectTrigger className="w-[160px]" aria-label={t("officialDwzAlgorithm")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OFFICIAL_DWZ_ALGORITHMS.map((a) => (
                <SelectItem key={a} value={a}>
                  {a === "aljechin"
                    ? t("officialDwzAlgorithmAljechin")
                    : t("officialDwzAlgorithmBotwinnik")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {isCustomizable(currentType) && (
          <Button variant="outline" size="sm" onClick={() => setLayoutOpen(true)} title={th("reports.layout")}>
            <Settings className="mr-2 h-4 w-4" />
            {t("layout")}
          </Button>
        )}

        <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)} title={th("reports.bulkOutput")}>
          <Layers className="mr-2 h-4 w-4" />
          {t("bulkOutput")}
        </Button>

        {/* Print-only report types have no Excel export. */}
        {hasExcelExport(currentType) && (
          <Button variant="outline" size="sm" onClick={handleDownloadExcel} title={th("reports.excel")}>
            <Download className="mr-2 h-4 w-4" />
            {t("excel")}
          </Button>
        )}

        <PrintButton liveUrl={liveUrl} label={t("printPdf")} />
      </div>

      <LayoutConfigSheet
        open={layoutOpen}
        onOpenChange={setLayoutOpen}
        tournamentId={tournamentId}
        reportType={currentType}
      />
      <BulkOutputDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        tournamentId={tournamentId}
        publicSlugOrId={publicSlugOrId}
        completedRounds={completedRounds}
        tournamentType={tournamentType}
        ratedFide={ratedFide}
        viewerIsSuperAdmin={viewerIsSuperAdmin}
        leagueSeason={leagueSeason}
      />
    </>
  );
}
