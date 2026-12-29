/**
 * Shape returned by /api/public/arbiters/[slugOrId]/stats. Mirrored as a wire
 * type so client components can be statically typed.
 */
export interface ArbiterStatsPayload {
  tournamentsHosted: number;
  totalPlayers: number;
  totalGames: number;
  federationsCovered: number;
  yearsActive: number;
  earliestYear: number | null;
  organisers: { name: string; count: number }[];
}

export interface CanonicalArbiter {
  kind: "canonical";
  id: string;
  name: string;
  publicSlug: string | null;
  arbiterTitle: string | null;
  arbiterFederation: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  accentColor: string | null;
  socialLinks: {
    website?: string;
    linkedin?: string;
    lichess?: string;
    chesscom?: string;
  } | null;
  aliases: { id: string; normalizedName: string; rawNames: string[] }[];
}

export interface StubArbiter {
  kind: "stub";
  aliasId: string;
  normalizedName: string;
  rawNames: string[];
}

export type ArbiterPayload = CanonicalArbiter | StubArbiter;
