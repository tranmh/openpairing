/**
 * Pure URL ↔ filter-state helpers for the landing explorer.
 *
 * Lives separate from the React component so the parsing and serialisation
 * is unit-testable and so both the server (page.tsx) and the client
 * (LandingExplorer) read state from the same source of truth — the URL —
 * without divergence.
 */

export type SortKey = "date_desc" | "date_asc" | "size_desc" | "name_asc";

export const VALID_SORTS: readonly SortKey[] = [
  "date_desc",
  "date_asc",
  "size_desc",
  "name_asc",
];

export const VALID_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "SWISS_TEAM",
  "RR_TEAM",
  "WAM",
  "KNOCKOUT",
  "KNOCKOUT_TEAM",
] as const;
export type TournamentType = (typeof VALID_TYPES)[number];

export const VALID_STATUSES = ["SETUP", "IN_PROGRESS", "COMPLETED"] as const;
export type TournamentStatus = (typeof VALID_STATUSES)[number];

export type ViewMode = "grid" | "map";
export const VALID_VIEWS: readonly ViewMode[] = ["grid", "map"];

export const PAGE_SIZE = 12;

export interface FilterState {
  q: string;
  types: TournamentType[];
  statuses: TournamentStatus[];
  sort: SortKey;
}

export const DEFAULT_FILTER: FilterState = {
  q: "",
  types: [],
  statuses: [],
  sort: "date_desc",
};

export const DEFAULT_PAGE = 1;

interface SearchParamsLike {
  get(name: string): string | null;
}

export function parseFilter(params: SearchParamsLike): FilterState {
  const sortRaw = params.get("sort") ?? "";
  const sort: SortKey = (VALID_SORTS as readonly string[]).includes(sortRaw)
    ? (sortRaw as SortKey)
    : "date_desc";

  const types = (params.get("type") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is TournamentType =>
      (VALID_TYPES as readonly string[]).includes(s),
    );

  const statuses = (params.get("status") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is TournamentStatus =>
      (VALID_STATUSES as readonly string[]).includes(s),
    );

  return {
    q: params.get("q") ?? "",
    types,
    statuses,
    sort,
  };
}

/**
 * Read the view mode from the URL. Only the explicit string "map" selects the
 * map; anything missing or unrecognised falls back to the grid so a garbage
 * `view` param can't strand the user on a blank surface.
 */
export function parseView(params: SearchParamsLike): ViewMode {
  return params.get("view") === "map" ? "map" : "grid";
}

export function parsePage(params: SearchParamsLike): number {
  const raw = parseInt(params.get("page") ?? "", 10);
  if (!Number.isFinite(raw)) return DEFAULT_PAGE;
  return Math.max(Math.trunc(raw), 1);
}

/**
 * Serialise filter + page back into a query string. Defaults are omitted so
 * the canonical URL for the unfiltered first page is just "/".
 */
export function serializeQuery(
  filter: FilterState,
  page: number,
  view: ViewMode = "grid",
): string {
  const params = new URLSearchParams();
  if (filter.q) params.set("q", filter.q);
  if (filter.types.length) params.set("type", filter.types.join(","));
  if (filter.statuses.length) params.set("status", filter.statuses.join(","));
  if (filter.sort !== "date_desc") params.set("sort", filter.sort);
  if (page > 1) params.set("page", String(page));
  if (view === "map") params.set("view", "map");
  const s = params.toString();
  return s ? `?${s}` : "";
}

/**
 * True when the explorer is in its default "fresh visit" state and the
 * server-rendered initial bundle is still valid — no need to fire a
 * client-side fetch.
 */
export function isDefaultState(filter: FilterState, page: number): boolean {
  return (
    filter.q === "" &&
    filter.types.length === 0 &&
    filter.statuses.length === 0 &&
    filter.sort === "date_desc" &&
    page === DEFAULT_PAGE
  );
}
