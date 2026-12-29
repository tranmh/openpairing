export interface LayoutColumn {
  key: string;
  label: string;
  visible: boolean;
}

const PLAYER_LIST_COLUMNS: LayoutColumn[] = [
  { key: "startingRank", label: "Rank", visible: true },
  { key: "name", label: "Name", visible: true },
  { key: "title", label: "Title", visible: true },
  { key: "rating", label: "Rating", visible: true },
  { key: "fideId", label: "FIDE ID", visible: true },
  { key: "federation", label: "Fed", visible: true },
  { key: "club", label: "Club", visible: true },
  { key: "ratingNational", label: "Nat. Rating", visible: false },
  { key: "ratingInternational", label: "Int. Rating", visible: false },
  { key: "nationalId", label: "Nat. ID", visible: false },
  { key: "birthDate", label: "Born", visible: false },
  { key: "sex", label: "Sex", visible: false },
  { key: "kFactor", label: "K", visible: false },
  { key: "group", label: "Group", visible: false },
  { key: "clubNumber", label: "Club No.", visible: false },
  // Optional (src/lib/reports/player-list-extras.ts): without a saved layout
  // shown when the tournament has age classes / a player has a public remark.
  { key: "ageClass", label: "Age class", visible: false },
  { key: "publicRemark", label: "Remark", visible: false },
];

const PAIRINGS_COLUMNS: LayoutColumn[] = [
  { key: "boardNumber", label: "Board", visible: true },
  { key: "whiteName", label: "White", visible: true },
  { key: "whiteRating", label: "W.Rtg", visible: false },
  { key: "blackName", label: "Black", visible: true },
  { key: "blackRating", label: "B.Rtg", visible: false },
  { key: "whiteTitle", label: "W.Title", visible: false },
  { key: "blackTitle", label: "B.Title", visible: false },
  { key: "whiteFed", label: "W.Fed", visible: false },
  { key: "blackFed", label: "B.Fed", visible: false },
];

const RESULTS_COLUMNS: LayoutColumn[] = [
  { key: "boardNumber", label: "Board", visible: true },
  { key: "whiteName", label: "White", visible: true },
  { key: "result", label: "Result", visible: true },
  { key: "blackName", label: "Black", visible: true },
  { key: "whiteRating", label: "W.Rtg", visible: false },
  { key: "blackRating", label: "B.Rtg", visible: false },
  { key: "whiteTitle", label: "W.Title", visible: false },
  { key: "blackTitle", label: "B.Title", visible: false },
  { key: "whiteFed", label: "W.Fed", visible: false },
  { key: "blackFed", label: "B.Fed", visible: false },
];

const STANDINGS_COLUMNS: LayoutColumn[] = [
  { key: "rank", label: "Rank", visible: true },
  { key: "name", label: "Name", visible: true },
  { key: "rating", label: "Rating", visible: true },
  { key: "score", label: "Score", visible: true },
];

const NORM_LIST_COLUMNS: LayoutColumn[] = [
  { key: "name", label: "Name", visible: true },
  { key: "ratingInternational", label: "Rating", visible: true },
  { key: "title", label: "Title", visible: true },
  { key: "federation", label: "Fed", visible: true },
  { key: "gamesPlayed", label: "Games", visible: true },
  { key: "score", label: "Score", visible: true },
  { key: "performanceRating", label: "Perf", visible: true },
  { key: "normType", label: "Norm", visible: true },
  { key: "achieved", label: "Status", visible: true },
];

const CUSTOMIZABLE_TYPES = [
  "starting-rank", "alphabetical", "pairings", "results",
  "standings", "standings-2col", "norm-list",
] as const;

export type CustomizableReportType = (typeof CUSTOMIZABLE_TYPES)[number];

export function isCustomizable(reportType: string): reportType is CustomizableReportType {
  return (CUSTOMIZABLE_TYPES as readonly string[]).includes(reportType);
}

const RIGHT_ALIGNED = new Set([
  "startingRank", "rating", "ratingNational", "ratingInternational",
  "kFactor", "clubNumber", "rank", "score", "whiteRating", "blackRating",
  "gamesPlayed", "performanceRating",
]);

export function isRightAligned(key: string): boolean {
  return RIGHT_ALIGNED.has(key);
}

export function getDefaultColumns(reportType: CustomizableReportType): LayoutColumn[] {
  switch (reportType) {
    case "starting-rank":
    case "alphabetical":
      return PLAYER_LIST_COLUMNS.map((c) => ({ ...c }));
    case "pairings":
      return PAIRINGS_COLUMNS.map((c) => ({ ...c }));
    case "results":
      return RESULTS_COLUMNS.map((c) => ({ ...c }));
    case "standings":
    case "standings-2col":
      return STANDINGS_COLUMNS.map((c) => ({ ...c }));
    case "norm-list":
      return NORM_LIST_COLUMNS.map((c) => ({ ...c }));
  }
}
