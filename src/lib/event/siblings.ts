/**
 * Server-side data for the event sibling strip shown above a grouped
 * tournament, on the public pages and in the dashboard. The pure href
 * resolver lives in ./sibling-href (client-safe); this module talks to the DB.
 *
 * See docs/plans/dashboard-event-switcher.md.
 */
import { LISTED_TOURNAMENT_WHERE, MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import { cache } from "react";
import { db } from "@/lib/db";
import { getPublicTabPaths } from "@/lib/public/public-tabs";
import { getTournamentTabs } from "@/lib/nav/tournament-tabs";
import { KNOCKOUT_TYPES } from "@/lib/tournament-types";
import type { DashboardAccess } from "@/lib/tournament-access";

export type SiblingScope = "dashboard" | "public";

export interface EventSiblingTournament {
  id: string;
  name: string;
  publicSlug: string | null;
  type: string;
  registrationOpen: boolean;
  checkInEnabled: boolean;
  onlinePlay: boolean;
}

export interface EventSiblings {
  id: string;
  name: string;
  publicSlug: string;
  createdById: string;
  /** `Event.kind` (STANDARD | LEAGUE_SEASON); absent in older fakes. */
  kind?: string;
  /** All tournaments of the event (incl. the current one), ordered by name. */
  tournaments: EventSiblingTournament[];
}

/**
 * Loads an event with its tournaments, ordered by name. `scope: "public"`
 * keeps only PUBLISHED tournaments — a DRAFT sibling 404s on every public URL,
 * so it must not get a public pill. The dashboard sees every sibling.
 *
 * React-cached per request (primitive args only, so cache hits work).
 */
export const loadEventSiblings = cache(
  async (eventId: string, scope: SiblingScope): Promise<EventSiblings | null> => {
    const event = await db.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        name: true,
        publicSlug: true,
        createdById: true,
        // Team leagues (Phase 6): a season's team tournaments are divisions (their public tabs).
        kind: true,
        tournaments: {
          where: scope === "public" ? LISTED_TOURNAMENT_WHERE : MAIN_TOURNAMENT,
          select: {
            id: true,
            name: true,
            publicSlug: true,
            type: true,
            registrationOpen: true,
            checkInEnabled: true,
            onlinePlay: true,
          },
          orderBy: { name: "asc" },
        },
      },
    });
    return event ?? null;
  },
);

/** Base path of a tournament on the given surface. */
export function siblingBase(
  scope: SiblingScope,
  tournament: { id: string; publicSlug: string | null },
): string {
  return scope === "public"
    ? `/public/tournaments/${tournament.publicSlug ?? tournament.id}`
    : `/tournaments/${tournament.id}`;
}

/**
 * Dashboard tab paths that exist for a sibling, given the viewer's access on
 * THAT sibling (a viewer may own one section and be read-only on another).
 * No access at all resolves like read-only — the minimal tab set.
 */
export function dashboardSiblingPaths(
  tournament: Pick<EventSiblingTournament, "type" | "registrationOpen" | "checkInEnabled" | "onlinePlay">,
  access: Pick<DashboardAccess, "readOnly" | "canAccessConfig"> | null,
): string[] {
  return getTournamentTabs({
    tournamentType: tournament.type,
    registrationOpen: tournament.registrationOpen,
    checkInEnabled: tournament.checkInEnabled,
    onlinePlay: tournament.onlinePlay,
    canAccessConfig: access?.canAccessConfig ?? false,
    readOnly: access ? access.readOnly : true,
  }).map((tab) => tab.path);
}

export interface PublicSiblingFlags {
  hasBroadcastGames: boolean;
  hasPhotos: boolean;
  /** A knockout stage under a non-knockout type (Bracket tab, see getPublicTabs). */
  hasKnockoutStage: boolean;
}

/**
 * Per-sibling flags that decide the optional public tabs (Games, Photos,
 * the Bracket of a pipeline with a knockout stage). Three grouped queries for
 * the whole event instead of counts per sibling.
 */
export async function loadPublicSiblingFlags(
  tournamentIds: string[],
): Promise<Map<string, PublicSiblingFlags>> {
  const flags = new Map<string, PublicSiblingFlags>(
    tournamentIds.map((id) => [
      id,
      { hasBroadcastGames: false, hasPhotos: false, hasKnockoutStage: false },
    ]),
  );
  if (tournamentIds.length === 0) return flags;

  const [broadcastRounds, gallery, knockoutStages] = await Promise.all([
    db.round.findMany({
      where: { tournamentId: { in: tournamentIds }, broadcastGames: { some: {} } },
      select: { tournamentId: true },
      distinct: ["tournamentId"],
    }),
    db.tournamentImage.groupBy({
      by: ["tournamentId"],
      where: {
        tournamentId: { in: tournamentIds },
        kind: "GALLERY",
        status: "APPROVED",
      },
    }),
    // A Swiss → KO pipeline or a conversion to knockout mid-event keeps the
    // type of stage 0 (docs/plans/arbiter-flexibility.md Phase 3).
    db.stage.findMany({
      where: {
        tournamentId: { in: tournamentIds },
        pairingSystem: { in: [...KNOCKOUT_TYPES] },
      },
      select: { tournamentId: true },
      distinct: ["tournamentId"],
    }),
  ]);
  for (const row of broadcastRounds) {
    const f = flags.get(row.tournamentId);
    if (f) f.hasBroadcastGames = true;
  }
  for (const row of gallery) {
    const f = flags.get(row.tournamentId);
    if (f) f.hasPhotos = true;
  }
  for (const row of knockoutStages) {
    const f = flags.get(row.tournamentId);
    if (f) f.hasKnockoutStage = true;
  }
  return flags;
}

/**
 * Public tab paths that exist for a sibling — the same tab builder that
 * PublicTournamentChrome renders, so a pill can never point at a hidden tab
 * (e.g. /bracket on a Swiss sibling, which 404s).
 */
export function publicSiblingPaths(
  tournament: Pick<EventSiblingTournament, "type" | "registrationOpen">,
  flags: PublicSiblingFlags | undefined,
  /** The sibling is a division of a league season (Phase 6): its league tabs exist. */
  leagueDivision = false,
): string[] {
  return getPublicTabPaths({
    type: tournament.type,
    registrationOpen: tournament.registrationOpen,
    hasBroadcastGames: flags?.hasBroadcastGames ?? false,
    hasPhotos: flags?.hasPhotos ?? false,
    hasKnockoutStage: flags?.hasKnockoutStage ?? false,
    ...(leagueDivision ? { leagueDivision } : {}),
  });
}
