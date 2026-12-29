import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { AuditEventType, AuditSeverity, AuditActorKind } from "@/generated/prisma/enums";
import { AUDIT_REGISTRY } from "@/lib/audit/registry";

export const AUDIT_PAGE_LIMIT = 50;

/** The report steps the public feed leaves out (see `listAuditEvents`, `publicOnly`). */
export const PUBLIC_HIDDEN_REPORT_TYPES: readonly AuditEventType[] = ["RESULT_ENTERED", "RESULT_OVERRIDDEN", "DISPUTE_OPENED"];
export const AUDIT_MAX_LIMIT = 100;

export interface AuditQuery {
  tournamentId: string;
  severity?: AuditSeverity[];
  actorKind?: AuditActorKind[];
  actorUserId?: string;
  entityType?: string;
  entityId?: string;
  type?: AuditEventType[];
  from?: Date;
  to?: Date;
  cursor?: { createdAt: Date; id: string };
  limit?: number;
  publicOnly?: boolean;
}

/**
 * Cursor-based audit query. Returns at most `limit + 1` rows so the caller can
 * detect whether more pages exist; the extra row is stripped before returning.
 * Mandatory pagination per the project's "no silent truncation" rule —
 * callers must page rather than rely on a higher cap.
 */
export async function listAuditEvents(q: AuditQuery) {
  const limit = Math.min(q.limit ?? AUDIT_PAGE_LIMIT, AUDIT_MAX_LIMIT);

  const where: Prisma.TournamentAuditEventWhereInput = {
    tournamentId: q.tournamentId,
    ...(q.severity?.length ? { severity: { in: q.severity } } : {}),
    ...(q.actorKind?.length ? { actorKind: { in: q.actorKind } } : {}),
    ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
    ...(q.entityType ? { entityType: q.entityType } : {}),
    ...(q.entityId ? { entityId: q.entityId } : {}),
    ...(q.type?.length ? { type: { in: q.type } } : {}),
    ...(q.from || q.to
      ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } }
      : {}),
  };

  if (q.publicOnly) {
    const visibleTypes = (Object.keys(AUDIT_REGISTRY) as AuditEventType[]).filter(
      (t) => AUDIT_REGISTRY[t].publicVisible,
    );
    where.type = where.type ?? { in: visibleTypes };
    // Team leagues (final review B1): a captain report's entries, corrections,
    // official scores and disputes (entity `teamPairing`, written by
    // `logReport`) are the director's and the teams' trail, never the public
    // feed's — the match may be held back (`reportVisibility`) or disputed.
    // Approvals and confirmations stay, projected without results by
    // `redactForPublic`. Column filters only (no JSON path: a NOT over a
    // missing key would drop every other row).
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
      { OR: [{ entityType: null }, { entityType: { not: "teamPairing" } }, { type: { notIn: [...PUBLIC_HIDDEN_REPORT_TYPES] } }] },
    ];
  }

  const orderBy: Prisma.TournamentAuditEventOrderByWithRelationInput[] = [
    { createdAt: "desc" },
    { id: "desc" },
  ];

  // Cursor: rows STRICTLY older than (cursor.createdAt, cursor.id) on the desc order.
  // Using a tuple comparison via OR clauses to keep results stable when multiple
  // events share the same millisecond.
  if (q.cursor) {
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
      {
        OR: [
          { createdAt: { lt: q.cursor.createdAt } },
          {
            AND: [{ createdAt: q.cursor.createdAt }, { id: { lt: q.cursor.id } }],
          },
        ],
      },
    ];
  }

  const rows = await db.tournamentAuditEvent.findMany({
    where,
    orderBy,
    take: limit + 1,
    include: {
      actor: { select: { id: true, name: true, email: true } },
    },
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore
    ? { createdAt: items[items.length - 1].createdAt.toISOString(), id: items[items.length - 1].id }
    : null;

  return { items, nextCursor };
}

const ENUM_VALUES: { severity: AuditSeverity[]; actorKind: AuditActorKind[] } = {
  severity: ["INFO", "NOTICE", "CRITICAL"],
  actorKind: ["USER", "SYSTEM", "PORTAL_PLAYER"],
};

function parseEnumList<T extends string>(input: string | null, allowed: readonly T[]): T[] | undefined {
  if (!input) return undefined;
  const parts = input.split(",").map((s) => s.trim()).filter(Boolean) as T[];
  const filtered = parts.filter((p) => (allowed as readonly string[]).includes(p));
  return filtered.length ? filtered : undefined;
}

function parseDate(input: string | null): Date | undefined {
  if (!input) return undefined;
  const d = new Date(input);
  return isNaN(d.getTime()) ? undefined : d;
}

function parseCursor(input: string | null): { createdAt: Date; id: string } | undefined {
  if (!input) return undefined;
  const [iso, id] = input.split("|");
  const d = new Date(iso);
  if (isNaN(d.getTime()) || !id) return undefined;
  return { createdAt: d, id };
}

export function parseAuditQuery(searchParams: URLSearchParams): Omit<AuditQuery, "tournamentId" | "publicOnly"> {
  return {
    severity: parseEnumList<AuditSeverity>(searchParams.get("severity"), ENUM_VALUES.severity),
    actorKind: parseEnumList<AuditActorKind>(searchParams.get("actorKind"), ENUM_VALUES.actorKind),
    actorUserId: searchParams.get("actorUserId") ?? undefined,
    entityType: searchParams.get("entityType") ?? undefined,
    entityId: searchParams.get("entityId") ?? undefined,
    from: parseDate(searchParams.get("from")),
    to: parseDate(searchParams.get("to")),
    cursor: parseCursor(searchParams.get("cursor")),
    limit: searchParams.get("limit") ? Number(searchParams.get("limit")) : undefined,
  };
}

export function encodeCursor(c: { createdAt: string; id: string } | null): string | null {
  return c ? `${c.createdAt}|${c.id}` : null;
}
