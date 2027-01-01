/** The filters of a profile's games: the same for the list and the PGN. Pure. */
import type { ProfileGame } from "./games";

export const GAME_FILTERS = ["tournament", "opponent", "colour", "format"] as const;
export type GameFilters = Partial<Record<(typeof GAME_FILTERS)[number], string>>;

/** An empty value is no filter. */
export function readGameFilters(get: (name: string) => string | null | undefined): GameFilters {
  return Object.fromEntries(GAME_FILTERS.flatMap((name) => (get(name) ? [[name, get(name)!]] : [])));
}

type Filterable = Pick<ProfileGame, "opponent" | "colour" | "format"> & { tournament: { id: string } };

export function filterGames<G extends Filterable>(games: readonly G[], f: GameFilters): G[] {
  return games.filter(
    (g) => (!f.tournament || g.tournament.id === f.tournament) && (!f.opponent || g.opponent === f.opponent) && (!f.colour || g.colour === f.colour) && (!f.format || g.format === f.format),
  );
}

export const gameQuery = (f: GameFilters, more: Record<string, string> = {}): string => new URLSearchParams({ ...f, ...more }).toString();
