export const FIDE_URLS = {
  FIDE_STANDARD: "https://ratings.fide.com/download/standard_rating_list_xml.zip",
  FIDE_RAPID: "https://ratings.fide.com/download/rapid_rating_list_xml.zip",
  FIDE_BLITZ: "https://ratings.fide.com/download/blitz_rating_list_xml.zip",
} as const;

export type FideListType = keyof typeof FIDE_URLS;

export const FIDE_LIST_TYPES = ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const satisfies readonly FideListType[];

// Hard cap on an uploaded FIDE zip (the real lists are ~6-25 MB zipped).
// Shared by the session-authed upload route and /api/internal/fide-import.
export const MAX_FIDE_UPLOAD_BYTES = 50 * 1024 * 1024;

export const RATING_LIST_TYPE_LABELS: Record<string, string> = {
  FIDE_STANDARD: "FIDE Standard",
  FIDE_RAPID: "FIDE Rapid",
  FIDE_BLITZ: "FIDE Blitz",
  NATIONAL: "National",
  DWZ: "DWZ",
};

export const MAPPABLE_FIELDS = [
  "name",
  "rating",
  "nationalId",
  "fideId",
  "title",
  "federation",
  "club",
  "birthDate",
  "sex",
  "kFactor",
  "skip",
] as const;

export type MappableField = (typeof MAPPABLE_FIELDS)[number];
