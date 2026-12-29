import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { listAuditEvents, parseAuditQuery, encodeCursor } from "@/lib/audit/query";
import { AUDIT_REGISTRY } from "@/lib/audit/registry";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/audit",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentAccess(id));

    const url = new URL(request.url);
    const query = parseAuditQuery(url.searchParams);

    const { items, nextCursor } = await listAuditEvents({ ...query, tournamentId: id });

    // Inline only the registry entries the response references — keeps the
    // payload small and avoids leaking the full event taxonomy to the client.
    const referencedTypes = new Set(items.map((i) => i.type));
    const registry = Object.fromEntries(
      [...referencedTypes].map((t) => [t, AUDIT_REGISTRY[t]]),
    );

    return NextResponse.json({
      items: items.map((i) => ({
        id: i.id,
        type: i.type,
        severity: i.severity,
        actorKind: i.actorKind,
        actor: i.actor,
        actorLabel: i.actorLabel,
        entityType: i.entityType,
        entityId: i.entityId,
        payload: i.payload,
        createdAt: i.createdAt.toISOString(),
      })),
      nextCursor: encodeCursor(nextCursor),
      registry,
    });
  },
);
