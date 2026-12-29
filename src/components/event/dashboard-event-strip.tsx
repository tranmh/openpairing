import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { checkOwnership } from "@/lib/auth-helpers";
import { getTournamentAccessBatch } from "@/lib/tournament-access";
import {
  dashboardSiblingPaths,
  loadEventSiblings,
  siblingBase,
} from "@/lib/event/siblings";
import { EventSiblingStrip } from "@/components/event/event-sibling-strip";

interface DashboardEventStripProps {
  eventId: string;
  tournamentId: string;
}

/**
 * Dashboard twin of the public event strip, mounted by TournamentHero above
 * the hero band of a grouped tournament. Sibling pills link to the dashboard
 * and keep the current tab when the sibling shows it for THIS viewer (access
 * is resolved per sibling: a viewer may own one section and only read
 * another). The event link goes to the event editor for its owner/admins —
 * same gate as /events/[id]/edit — and to the public event hub otherwise.
 */
export async function DashboardEventStrip({
  eventId,
  tournamentId,
}: DashboardEventStripProps) {
  const event = await loadEventSiblings(eventId, "dashboard");
  if (!event) return null;

  const session = await auth();
  const canEditEvent = session?.user?.id
    ? checkOwnership(session.user.role ?? "", session.user.id, event.createdById)
    : false;

  const showPills = event.tournaments.length > 1;
  // One role lookup + at most one collaborator query for the whole event —
  // same rules as getTournamentAccess, without ~3 queries per sibling.
  const accesses = showPills
    ? await getTournamentAccessBatch(event.tournaments.map((tr) => tr.id))
    : new Map<string, null>();

  const siblings = event.tournaments.map((tr) => ({
    id: tr.id,
    name: tr.name,
    base: siblingBase("dashboard", tr),
    paths: showPills ? dashboardSiblingPaths(tr, accesses.get(tr.id) ?? null) : [""],
  }));

  const tPublicNav = await getTranslations("publicNav");
  const tEvent = await getTranslations("event");

  return (
    <EventSiblingStrip
      eventName={event.name}
      eventHref={
        canEditEvent ? `/events/${event.id}/edit` : `/public/events/${event.publicSlug}`
      }
      eventLinkTitle={canEditEvent ? tEvent("edit") : tPublicNav("eventBreadcrumb")}
      siblings={siblings}
      currentId={tournamentId}
      currentBase={`/tournaments/${tournamentId}`}
    />
  );
}
