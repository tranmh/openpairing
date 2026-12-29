"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RATING_LIST_TYPE_LABELS } from "@/lib/rating-lists/constants";
import { fideFallbackOrder } from "@/lib/rating-lists/fide-fallback";
import { Search, Loader2, Check, AlertTriangle } from "lucide-react";
import type { PlayerFormValues } from "@/lib/validations/player";
import type { RatingListType } from "@/generated/prisma/client";
import { apiFetch } from "@/lib/client/api-fetch";

/** Wire shape produced by `/api/rating-lists/search` after the merge pass.
 *  Mirrors `MergedSearchEntry` in `src/lib/rating-lists/search-merge.ts`. */
export interface SearchResult {
  identityKey: string;
  name: string;
  title: string | null;
  fideId: string | null;
  nationalId: string | null;
  pkz: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  club: string | null;
  kFactor: number | null;
  /** DWZ evaluation index from the human's DWZ source entry. Drives the
   *  rating-preview development-coefficient cap — must be stored on the Player
   *  so an established player isn't mistaken for a brand-new one ("+276" bug). */
  dwzIndex: number | null;
  /** Map of list type → rating. One human, one row, up to 4 keys. */
  ratings: Partial<Record<RatingListType, number>>;
  sources: { type: RatingListType | string; validityPeriod: string | null }[];
}

interface PlayerSearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (data: Partial<PlayerFormValues>) => void;
  onInsert?: (data: Partial<PlayerFormValues>) => Promise<void>;
  addedKeys?: Set<string>;
  /** Tournament's preferred FIDE rating list. Drives the default
   *  `typeFilter` dropdown value and which `ratings[*]` gets stored as
   *  `ratingInternational` when the user adds a player. Undefined for the
   *  legacy "any rating works" mode. */
  fideRatingType?: RatingListType | string;
  /** Seeds the name field and auto-runs the search once when the dialog
   *  opens. Used in link mode so the arbiter lands on their player's likely
   *  rating-list rows without retyping the name. */
  initialNameQuery?: string;
  /** Link mode: the form already describes an existing player, so the picker
   *  is only filling in missing identity data. Surfaces the opt-in
   *  "also update ratings" checkbox (unchecked by default). */
  linkMode?: boolean;
}

const PAGE_SIZE = 50;

const TYPE_BADGE_CLASSES: Record<string, string> = {
  FIDE_STANDARD: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
  FIDE_RAPID: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200",
  FIDE_BLITZ: "bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200",
  NATIONAL: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200",
  DWZ: "bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200",
};

/** Column order for the rating cells. Mirrors `LIST_TYPE_ORDER` in
 *  search-merge.ts. Kept here too so the picker doesn't import a
 *  server-only constant. */
const RATING_COLUMNS: ReadonlyArray<RatingListType> = [
  "FIDE_STANDARD" as RatingListType,
  "FIDE_RAPID" as RatingListType,
  "FIDE_BLITZ" as RatingListType,
  "DWZ" as RatingListType,
  "NATIONAL" as RatingListType,
];

interface PickedRating {
  type: RatingListType | null;
  value: number;
  /** True when the picked type differs from the tournament's preferred type. */
  fallback: boolean;
}

function pickRatingForTournament(
  ratings: Partial<Record<RatingListType, number>>,
  preferred: RatingListType | string | undefined,
): PickedRating {
  if (preferred && ratings[preferred as RatingListType] !== undefined) {
    return {
      type: preferred as RatingListType,
      value: ratings[preferred as RatingListType]!,
      fallback: false,
    };
  }
  // Preferred type missing → fall back through the flavour-aware FIDE order
  // (e.g. Blitz events: Blitz → Standard → Rapid; DWZ/NATIONAL never
  // substitute) so the user at least sees *some* FIDE rating instead of
  // zero. Flag the result so the picker UI can warn.
  for (const type of fideFallbackOrder(preferred)) {
    if (ratings[type] !== undefined) {
      return { type, value: ratings[type]!, fallback: !!preferred };
    }
  }
  return { type: null, value: 0, fallback: false };
}

function pickNationalRating(
  ratings: Partial<Record<RatingListType, number>>,
): number {
  return (
    ratings["DWZ" as RatingListType] ??
    ratings["NATIONAL" as RatingListType] ??
    0
  );
}

export interface MapEntryOptions {
  /** Whether to copy the matched entry's ratings into the payload.
   *
   *  Add mode: true (the default) — a brand-new player has nothing to lose.
   *  Link mode (editing an existing player): false unless the arbiter ticks
   *  "also update ratings", because the picked row may legitimately carry no
   *  rating of one flavour and must not overwrite a correct stored value. */
  includeRatings?: boolean;
}

export function mapEntryToFormData(
  entry: SearchResult,
  fideRatingType: RatingListType | string | undefined,
  options: MapEntryOptions = {},
): Partial<PlayerFormValues> {
  const { includeRatings = true } = options;
  const data: Partial<PlayerFormValues> = {
    name: entry.name,
    title: entry.title || undefined,
    fideId: entry.fideId || undefined,
    nationalId: entry.nationalId || undefined,
    // The DSB person key — the stable identity behind the per-club
    // membership number in `nationalId`.
    pkz: entry.pkz || undefined,
    federation: entry.federation || undefined,
    club: entry.club || undefined,
    birthDate: entry.birthDate || undefined,
    sex: entry.sex || undefined,
    kFactor: entry.kFactor ?? undefined,
    // Carry the DWZ index so the rating preview uses the experienced
    // development-coefficient cap for established players ("+276" fix).
    dwzIndex: entry.dwzIndex ?? undefined,
  };

  if (includeRatings) {
    // Only emit a rating key the entry actually HAS. The old unconditional
    // `picked.value` / `pickNationalRating()` both fall back to 0, which is
    // harmless on Add (form defaults are 0 anyway) but would zero out a
    // correct stored rating when merging onto an existing player.
    const picked = pickRatingForTournament(entry.ratings, fideRatingType);
    if (picked.type !== null) data.ratingInternational = picked.value;
    const national = pickNationalRating(entry.ratings);
    if (national > 0) data.ratingNational = national;
  }

  return data;
}

interface SearchQuery {
  name: string;
  club: string;
  type: string;
}

type SearchOutcome =
  | { ok: true; entries: SearchResult[]; hasMore: boolean }
  | { ok: false; error: string };

/** Trimmed query, or null when neither name nor club has 2+ characters. */
function buildSearchQuery(name: string, club: string, type: string): SearchQuery | null {
  const trimmedName = name.trim();
  const trimmedClub = club.trim();
  if (trimmedName.length < 2 && trimmedClub.length < 2) return null;
  return { name: trimmedName, club: trimmedClub, type };
}

async function requestSearch(query: SearchQuery): Promise<SearchOutcome> {
  try {
    const params = new URLSearchParams();
    if (query.name.length >= 2) params.set("q", query.name);
    if (query.club.length >= 2) params.set("club", query.club);
    if (query.type !== "ALL") params.set("type", query.type);
    params.set("limit", String(PAGE_SIZE));

    const res = await apiFetch<{ entries: SearchResult[]; hasMore: boolean }>(
      `/api/rating-lists/search?${params.toString()}`,
      { errorBody: "strict" },
    );
    if (!res.ok) {
      return { ok: false, error: res.error || "Search failed" };
    }
    const data: { entries: SearchResult[]; hasMore: boolean } = res.data;
    return { ok: true, entries: data.entries, hasMore: data.hasMore };
  } catch {
    return { ok: false, error: "Network error" };
  }
}

function isAlreadyAdded(entry: SearchResult, addedKeys?: Set<string>): boolean {
  if (!addedKeys || addedKeys.size === 0) return false;
  if (entry.fideId && addedKeys.has(`fide:${entry.fideId}`)) return true;
  if (entry.nationalId && addedKeys.has(`nat:${entry.nationalId}`)) return true;
  return false;
}

export function PlayerSearchModal({
  open,
  onOpenChange,
  onSelect,
  onInsert,
  addedKeys,
  fideRatingType,
  initialNameQuery,
  linkMode = false,
}: PlayerSearchModalProps) {
  const t = useTranslations("playerSearch");
  const trl = useTranslations("ratingList");
  const tc = useTranslations("common");
  const [nameQuery, setNameQuery] = useState(initialNameQuery ?? "");
  const [clubQuery, setClubQuery] = useState("");
  // Default to "ALL" so the user sees every matching human regardless of
  // which list each appears in. The picker is rating-system-aware on
  // *Add* — `mapEntryToFormData` reads `fideRatingType` and stores the
  // matching FIDE rating into `ratingInternational` — so the dropdown
  // filter doesn't need to do that work too. Pre-filtering by
  // `fideRatingType` was hiding DWZ-only and other-flavour rows for no
  // benefit since the merged result already shows all four ratings per row.
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [inserting, setInserting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  /** Link mode opt-in: pull the matched row's ratings too. Unchecked by
   *  default — linking must never silently rewrite a rating. */
  const [alsoUpdateRatings, setAlsoUpdateRatings] = useState(false);
  /** True while the visible query came from `initialNameQuery` rather than
   *  the user, so the next unseeded open can clear it instead of showing the
   *  previously edited player's name. */
  const [seeded, setSeeded] = useState(false);

  /** Which rating columns to render — the union of types present in the
   *  current page of merged results. Keeps the table compact when only one
   *  list type matched the search. */
  const activeRatingColumns = useMemo(() => {
    const present = new Set<string>();
    for (const r of results) {
      for (const key of Object.keys(r.ratings)) present.add(key);
    }
    return RATING_COLUMNS.filter((col) => present.has(col));
  }, [results]);

  const applySearchOutcome = useCallback((outcome: SearchOutcome) => {
    if (outcome.ok) {
      setResults(outcome.entries);
      setHasMore(outcome.hasMore);
    } else {
      setError(outcome.error);
      setResults([]);
      setHasMore(false);
    }
    setLoading(false);
  }, []);

  function beginSearch() {
    setLoading(true);
    setError(null);
    setSearched(true);
  }

  async function runSearch() {
    const query = buildSearchQuery(nameQuery, clubQuery, typeFilter);
    if (!query) return;
    beginSearch();
    applySearchOutcome(await requestSearch(query));
  }

  function handleSearch() {
    void runSearch();
  }

  // Runs once per open (on the open transition below, never on re-render).
  // Link mode: seed the name field from the player being edited and run the
  // search so the dialog opens on their likely matches; reopening for a
  // different player searches again. Synchronous state is adjusted while
  // rendering; the effect below only performs the request.
  const [autoSearched, setAutoSearched] = useState<SearchQuery | null>(null);
  // Starts "closed" so a dialog mounted already open still auto-searches.
  const [prevOpen, setPrevOpen] = useState(false);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open) {
      // The rating opt-in is a per-link decision, never sticky.
      setAlsoUpdateRatings(false);
    } else {
      const seedQuery = buildSearchQuery(initialNameQuery ?? "", clubQuery, typeFilter);
      if ((initialNameQuery ?? "").trim().length >= 2 && seedQuery) {
        setSeeded(true);
        setNameQuery(initialNameQuery!);
        beginSearch();
        setAutoSearched(seedQuery);
      } else if (seeded) {
        // Reopened without a seed (e.g. Add player right after editing
        // someone) — don't leave the previous player's name and hits behind.
        setSeeded(false);
        setNameQuery("");
        setResults([]);
        setSearched(false);
      }
    }
  }

  useEffect(() => {
    if (!autoSearched) return;
    let cancelled = false;
    requestSearch(autoSearched).then((outcome) => {
      if (!cancelled) applySearchOutcome(outcome);
    });
    return () => {
      cancelled = true;
    };
  }, [autoSearched, applySearchOutcome]);

  function handleSelect(entry: SearchResult) {
    onSelect(
      mapEntryToFormData(entry, fideRatingType, {
        // Linking fills identity only unless the arbiter opted in.
        includeRatings: linkMode ? alsoUpdateRatings : true,
      }),
    );
    onOpenChange(false);
  }

  async function handleInsert(entry: SearchResult) {
    if (!onInsert) return;
    setInserting(entry.identityKey);
    try {
      await onInsert(mapEntryToFormData(entry, fideRatingType));
      // Drop the inserted row from the in-memory list — the parent's
      // `addedKeys` set updates async, so this avoids the row briefly
      // re-rendering with "Already added" before the next render cycle.
      setResults((prev) => prev.filter((r) => r.identityKey !== entry.identityKey));
    } finally {
      setInserting(null);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  }

  const canSearch = nameQuery.trim().length >= 2 || clubQuery.trim().length >= 2;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              placeholder={t("searchPlaceholder")}
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <Input
              placeholder={t("clubPlaceholder")}
              value={clubQuery}
              onChange={(e) => setClubQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Select
              value={typeFilter}
              onValueChange={(v) => setTypeFilter(v ?? "ALL")}
              items={{
                ALL: t("allLists"),
                FIDE_STANDARD: trl("typeLabels.FIDE_STANDARD"),
                FIDE_RAPID: trl("typeLabels.FIDE_RAPID"),
                FIDE_BLITZ: trl("typeLabels.FIDE_BLITZ"),
                NATIONAL: trl("typeLabels.NATIONAL"),
                DWZ: trl("typeLabels.DWZ"),
              }}
            >
              <SelectTrigger className="w-full sm:w-[200px]" aria-label={t("list")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">{t("allLists")}</SelectItem>
                <SelectItem value="FIDE_STANDARD">{trl("typeLabels.FIDE_STANDARD")}</SelectItem>
                <SelectItem value="FIDE_RAPID">{trl("typeLabels.FIDE_RAPID")}</SelectItem>
                <SelectItem value="FIDE_BLITZ">{trl("typeLabels.FIDE_BLITZ")}</SelectItem>
                <SelectItem value="NATIONAL">{trl("typeLabels.NATIONAL")}</SelectItem>
                <SelectItem value="DWZ">{trl("typeLabels.DWZ")}</SelectItem>
              </SelectContent>
            </Select>
            <Button
              onClick={handleSearch}
              disabled={loading || !canSearch}
              className="sm:ml-auto"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              {tc("search")}
            </Button>
          </div>

          <p className="text-xs text-muted-foreground">{t("wildcardHint")}</p>

          {linkMode && (
            <div className="flex items-center gap-2">
              <input
                id="alsoUpdateRatings"
                type="checkbox"
                checked={alsoUpdateRatings}
                onChange={(e) => setAlsoUpdateRatings(e.target.checked)}
              />
              <label htmlFor="alsoUpdateRatings" className="text-xs text-muted-foreground">
                {t("alsoUpdateRatings")}
              </label>
            </div>
          )}

          {error && <p className="text-sm text-red-500">{error}</p>}

          {loading && results.length === 0 && (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          )}

          {!loading && searched && results.length === 0 && !error && (
            <div className="flex items-center justify-center py-8">
              <p className="text-sm text-muted-foreground">{t("noPlayersFound")}</p>
            </div>
          )}

          {results.length > 0 && (
            <>
              <div
                className={`min-h-0 flex-1 overflow-auto rounded-md border transition-opacity ${loading ? "opacity-60" : ""}`}
              >
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">{tc("name")}</th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">{tc("title")}</th>
                      {activeRatingColumns.map((col) => (
                        <th
                          key={col}
                          className="px-3 py-2 text-right font-medium text-muted-foreground whitespace-nowrap"
                        >
                          {trl(`typeLabels.${col}` as "typeLabels.FIDE_STANDARD")}
                        </th>
                      ))}
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">{tc("club")}</th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">{tc("federation")}</th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">FIDE ID</th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap">{t("list")}</th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((entry) => {
                      const added = isAlreadyAdded(entry, addedKeys);
                      const picked = pickRatingForTournament(entry.ratings, fideRatingType);
                      return (
                        <tr
                          key={entry.identityKey}
                          className={`border-b hover:bg-muted/30 ${added ? "opacity-50" : ""}`}
                        >
                          <td className="px-3 py-2 whitespace-nowrap">{entry.name}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{entry.title || "-"}</td>
                          {activeRatingColumns.map((col) => {
                            const value = entry.ratings[col];
                            const isPicked =
                              !!fideRatingType && picked.type === col && picked.value > 0;
                            return (
                              <td
                                key={col}
                                className={`px-3 py-2 text-right whitespace-nowrap ${
                                  isPicked ? "font-semibold" : ""
                                }`}
                              >
                                {value ?? "-"}
                              </td>
                            );
                          })}
                          <td className="px-3 py-2 whitespace-nowrap">{entry.club || "-"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{entry.federation || "-"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{entry.fideId || "-"}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1">
                              {entry.sources.map((source) => (
                                <Badge
                                  key={source.type}
                                  className={TYPE_BADGE_CLASSES[source.type] ?? ""}
                                >
                                  {RATING_LIST_TYPE_LABELS[source.type] ?? source.type}
                                </Badge>
                              ))}
                              {picked.fallback && picked.type && (
                                <span
                                  className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"
                                  title={t("fideRatingMissing", {
                                    preferred: trl(
                                      `typeLabels.${fideRatingType}` as "typeLabels.FIDE_STANDARD",
                                    ),
                                    fallback: trl(
                                      `typeLabels.${picked.type}` as "typeLabels.FIDE_STANDARD",
                                    ),
                                  })}
                                >
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {added ? (
                              <span
                                className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                                title={t("alreadyAdded")}
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden />
                                {t("alreadyAdded")}
                              </span>
                            ) : (
                              <div className="flex gap-1">
                                {onInsert && (
                                  <Button
                                    size="sm"
                                    disabled={inserting === entry.identityKey}
                                    onClick={() => handleInsert(entry)}
                                  >
                                    {inserting === entry.identityKey ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      "+"
                                    )}
                                  </Button>
                                )}
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleSelect(entry)}
                                >
                                  {tc("select")}
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {hasMore && (
                <p className="text-xs text-muted-foreground">
                  {t("refineHint", { shown: results.length })}
                </p>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
