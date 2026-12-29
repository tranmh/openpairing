import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { listAuditEvents, parseAuditQuery, encodeCursor } from "@/lib/audit/query";
import { redactForPublic } from "@/lib/audit/redact";
import { AUDIT_REGISTRY } from "@/lib/audit/registry";
import { route } from "@/lib/api/route";
import { isLineupDivision } from "@/lib/league/lineup-mode";

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/audit",
  { ns: "apiError" },
  async (request, { slugOrId }) => {
    const tE = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json({ error: tE("tournamentNotFound") }, { status: 404 });
    }

    const url = new URL(request.url);
    const query = parseAuditQuery(url.searchParams);

    const { items, nextCursor } = await listAuditEvents({
      ...query,
      tournamentId: tournament.id,
      publicOnly: true,
    });

    // A league-mode division holding captain results back (team leagues, final
    // review B1): the director's board changes and dispute results stay out
    // too. Read from the row the resolver already holds.
    const auditContext = { holdLeagueResults: isLineupDivision(tournament) && tournament.leagueReleaseResults === false };
    const redacted = items.map((i) =>
      redactForPublic({
        id: i.id,
        tournamentId: i.tournamentId,
        type: i.type,
        severity: i.severity,
        actorKind: i.actorKind,
        actorUserId: i.actorUserId,
        actorLabel: i.actorLabel,
        actor: i.actor,
        entityType: i.entityType,
        entityId: i.entityId,
        payload: i.payload as Record<string, unknown>,
        createdAt: i.createdAt,
      }, auditContext),
    );

    const referencedTypes = new Set(redacted.map((r) => r.type));
    const registry = Object.fromEntries(
      [...referencedTypes].map((t) => [t, AUDIT_REGISTRY[t]]),
    );

    return NextResponse.json({
      items: redacted.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      nextCursor: encodeCursor(nextCursor),
      registry,
    });
  },
);
