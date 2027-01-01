/**
 * Wire types shared by landing API endpoints and landing components. Mirrors
 * the JSON shape returned by /api/public/tournaments etc. so the client can
 * be statically typed without round-tripping through Prisma.
 */

import type { HighlightType } from "@/generated/prisma/client";

export interface PublicTournament {
  id: string;
  name: string;
  type: string;
  /** A 1-against-1 match (type KNOCKOUT). */
  isMatch?: boolean;
  status: "SETUP" | "IN_PROGRESS" | "COMPLETED";
  /** Played right now (`src/lib/public/live-status.ts`), not merely IN_PROGRESS. */
  live?: boolean;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  dateFrom: string | null;
  dateTo: string | null;
  rounds: number;
  publicSlug: string | null;
  registrationOpen: boolean;
  registrationDeadline: string | null;
  timeControlType: string | null;
  federation: string | null;
  organizer: string | null;
  heroImageUrl: string | null;
  playerCount: number;
  /** Set when the tournament belongs to an Event (Veranstaltung). null = standalone. */
  event: { id: string; name: string; publicSlug: string } | null;
}

export interface TournamentListResponse {
  items: PublicTournament[];
  total: number;
  page: number;
  pageSize: number;
  facets: {
    byType: Record<string, number>;
    byStatus: Record<string, number>;
  };
}

export interface PublicStats {
  totalTournaments: number;
  totalPlayers: number;
  totalGames: number;
  biggest: {
    id: string;
    name: string;
    publicSlug: string | null;
    playerCount: number;
  } | null;
  mostActiveOrganizer: { name: string; count: number } | null;
}

export interface ActivityItem {
  type: "TOURNAMENT_CREATED" | "TOURNAMENT_COMPLETED" | "ROUND_COMPLETED" | "REGISTRATION_OPENED";
  at: string;
  tournamentId: string;
  tournamentName: string;
  publicSlug: string;
  roundNumber?: number;
}

export interface LandingHighlight {
  id: string;
  type: HighlightType;
  payload: Record<string, unknown>;
  playerName: string;
  tournamentId: string;
  tournamentName: string;
  publicSlug: string | null;
  at: string;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  wins: number;
  events: number;
  points: number;
}

export interface LiveStanding {
  tournamentName: string;
  publicSlug: string | null;
  currentRound: number;
  variant: "individual" | "team";
  top3: { rank: number; name: string; score: number }[];
}

export interface TournamentTimeseriesPoint {
  month: string;
  count: number;
}

export type SortKey = "date_desc" | "date_asc" | "size_desc" | "name_asc";
export type ViewMode = "grid" | "calendar" | "map";

/** Lean wire shape for a single map marker. */
export interface MapTournament {
  id: string;
  name: string;
  slug: string | null;
  lat: number;
  lng: number;
  status: string;
  live?: boolean;
  type: string;
}

export interface MapResponse {
  points: MapTournament[];
  /** Number of markers actually returned (after the cap). */
  returned: number;
  /** Total tournaments with coordinates matching the filter (before the cap). */
  matched: number;
  /** True when `matched > returned`, i.e. the cap clipped the result. */
  capped: boolean;
}
