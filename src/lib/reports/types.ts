import type { TournamentType } from "@/generated/prisma/client";
import type { NormResult } from "@/lib/fide/title-norm";

/**
 * The header block every report prints: the HTML report views
 * (`reports/_views/`) and the Excel workbooks (`src/lib/export/excel-reports.ts`)
 * both build it from the loaded tournament. The report components and the
 * `excel.ts` builders accept the wider `type: string`.
 */
export interface ReportTournamentInfo {
  name: string;
  type: TournamentType;
  dateFrom: Date | null;
  dateTo: Date | null;
  location: string | null;
}

/** One player card: built by the reports page view and the Excel export. */
export interface PlayerCardData {
  name: string;
  title: string | null;
  ratingInternational: number;
  ratingNational: number;
  dwzIndex: number | null;
  fideId: string | null;
  nationalId: string | null;
  federation: string | null;
  club: string | null;
  birthDate: Date | null;
  startingRank: number;
  totalScore: number;
  gameCount: number;
  performanceRating: number;
  norms: NormResult[] | null;
  rounds: {
    roundNumber: number;
    opponentName: string | null;
    opponentRating: number | null;
    color: "W" | "B" | null;
    result: string;
  }[];
}
