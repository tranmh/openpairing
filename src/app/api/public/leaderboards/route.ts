import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/api/route";
import { movedOutRowSql } from "@/lib/event/moved-out";

// Runs on every request, as it always has. Until the route-helper sweep this
// file exported `revalidate = 300`, but the handler called getTranslations()
// first, which reads headers() and opted the route out of prerendering, so
// the revalidate never took effect and no Cache-Control was set. route()
// translates lazily, so without this marker the revalidate would start
// caching. Whether caching is wanted is an open follow-up
// (docs/plans/maintainability-refactoring.md, Issue 2).
export const dynamic = "force-dynamic";

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  wins: number;
  events: number;
  points: number;
}

interface RawRow {
  playerId: string;
  name: string;
  wins: bigint;
  events: bigint;
  points: number | null;
}

const LIMIT = 10;

/** A player moved within an event (A's withdrawn row + B's row) counts that
 *  event once in `events` (src/lib/event/moved-out.ts). */
const MOVED_OUT = movedOutRowSql({ player: "pl", tournament: "t" });

/**
 * Top players by aggregate points across all tournaments.
 *
 * Points mapping mirrors the in-app standings:
 *   - 1.0 for WHITE_WIN/BYE/WHITE_WIN_FORFEIT (white side)
 *   - 1.0 for BLACK_WIN/BLACK_WIN_FORFEIT (black side)
 *   - 0.5 for DRAW / DRAW_FORFEIT (both sides) and HALF_POINT_BYE
 *   - 0   otherwise
 *
 * One SQL pass keeps this cheap even with millions of pairings, since the
 * Pairing.whitePlayerId / blackPlayerId indexes carry the join.
 *
 * A test copy (docs/plans/arbiter-flexibility.md, Phase 6) counts neither its
 * random results nor as an event.
 */
export const GET = route(
  "GET /api/public/leaderboards",
  { ns: "apiError" },
  async () => {
    const rows = await db.$queryRaw<RawRow[]>`
      WITH player_results AS (
        SELECT
          p."whitePlayerId" AS "playerId",
          CASE
            WHEN p.result IN ('WHITE_WIN', 'WHITE_WIN_FORFEIT', 'BYE') THEN 1.0
            WHEN p.result IN ('DRAW', 'DRAW_FORFEIT', 'HALF_POINT_BYE') THEN 0.5
            ELSE 0.0
          END AS pts,
          CASE WHEN p.result IN ('WHITE_WIN', 'WHITE_WIN_FORFEIT', 'BYE') THEN 1 ELSE 0 END AS win
        FROM "Pairing" p
        JOIN "Round" r ON r.id = p."roundId"
        JOIN "Tournament" t ON t.id = r."tournamentId"
        WHERE p."whitePlayerId" IS NOT NULL
          AND p.result <> 'NOT_PLAYED'
          AND t."isTestCopy" = false
        UNION ALL
        SELECT
          p."blackPlayerId" AS "playerId",
          CASE
            WHEN p.result IN ('BLACK_WIN', 'BLACK_WIN_FORFEIT') THEN 1.0
            WHEN p.result IN ('DRAW', 'DRAW_FORFEIT') THEN 0.5
            ELSE 0.0
          END AS pts,
          CASE WHEN p.result IN ('BLACK_WIN', 'BLACK_WIN_FORFEIT') THEN 1 ELSE 0 END AS win
        FROM "Pairing" p
        JOIN "Round" r ON r.id = p."roundId"
        JOIN "Tournament" t ON t.id = r."tournamentId"
        WHERE p."blackPlayerId" IS NOT NULL
          AND p.result <> 'NOT_PLAYED'
          AND t."isTestCopy" = false
      ),
      aggregated AS (
        SELECT
          "playerId",
          SUM(pts)::float AS points,
          SUM(win)::bigint AS wins,
          COUNT(*)::bigint AS games
        FROM player_results
        WHERE "playerId" IS NOT NULL
        GROUP BY "playerId"
      ),
      name_events AS (
        SELECT pl.name, COUNT(DISTINCT pl."tournamentId")::bigint AS events
        FROM "Player" pl
        JOIN "Tournament" t ON t.id = pl."tournamentId"
        WHERE t."isTestCopy" = false
          AND NOT ${MOVED_OUT}
        GROUP BY pl.name
      )
      SELECT
        a."playerId",
        pl.name,
        a.wins,
        a.points,
        COALESCE(ne.events, 1::bigint) AS events
      FROM aggregated a
      JOIN "Player" pl ON pl.id = a."playerId"
      LEFT JOIN name_events ne ON ne.name = pl.name
      ORDER BY a.points DESC, a.wins DESC
      LIMIT ${LIMIT};
    `;

    const items: LeaderboardEntry[] = rows.map((r) => ({
      playerId: r.playerId,
      name: r.name,
      wins: Number(r.wins),
      events: Number(r.events),
      points: Number(r.points ?? 0),
    }));

    return NextResponse.json({ items });
  },
);
