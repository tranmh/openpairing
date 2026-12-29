import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AuditEventType } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { getEntry } from "@/lib/audit/registry";
import { pickChanged } from "@/lib/audit/diff";
import type { Actor } from "@/lib/audit/actor";

type Executor = PrismaClient | Prisma.TransactionClient;

export interface LogAuditNewArgs {
  tournamentId: string;
  actor: Actor;
  type: AuditEventType;
  entity?: { type: string; id?: string | null };
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: Record<string, unknown>;
}

export interface LogAuditLegacyArgs {
  tournamentId: string;
  actorUserId: string;
  type: AuditEventType;
  payload: Record<string, unknown>;
}

function isLegacy(args: LogAuditNewArgs | LogAuditLegacyArgs): args is LogAuditLegacyArgs {
  return "actorUserId" in args && "payload" in args;
}

function actorFields(actor: Actor): {
  actorKind: "USER" | "SYSTEM" | "PORTAL_PLAYER";
  actorUserId: string | null;
  actorLabel: string | null;
} {
  switch (actor.kind) {
    case "USER":          return { actorKind: "USER",          actorUserId: actor.userId,    actorLabel: null };
    case "SYSTEM":        return { actorKind: "SYSTEM",        actorUserId: null,            actorLabel: actor.label };
    case "PORTAL_PLAYER": return { actorKind: "PORTAL_PLAYER", actorUserId: null,            actorLabel: actor.emailHash };
  }
}

/**
 * Append a row to the tournament audit log.
 *
 * - Pass a transaction client when the audit must commit atomically with the
 *   underlying mutation (the recommended pattern for state-changing routes).
 * - Severity is derived from `AUDIT_REGISTRY` so callers can't accidentally
 *   downgrade a CRITICAL action.
 * - `before`/`after` are reduced to changed fields (payload stays small).
 */
export async function logAudit(args: LogAuditNewArgs | LogAuditLegacyArgs, tx?: Executor): Promise<void> {
  const client = tx ?? db;

  if (isLegacy(args)) {
    const entry = getEntry(args.type);
    await client.tournamentAuditEvent.create({
      data: {
        tournamentId: args.tournamentId,
        type: args.type,
        severity: entry.severity,
        actorKind: "USER",
        actorUserId: args.actorUserId,
        actorLabel: null,
        entityType: null,
        entityId: null,
        payload: args.payload as unknown as Prisma.InputJsonValue,
      },
    });
    return;
  }

  const entry = getEntry(args.type);
  const { actorKind, actorUserId, actorLabel } = actorFields(args.actor);

  const beforeDiff = args.before && args.after ? pickChanged(args.before, args.after) : args.before ?? undefined;
  const afterDiff = args.before && args.after ? pickChanged(args.after, args.before) : args.after ?? undefined;

  const payload: Record<string, unknown> = {};
  if (beforeDiff !== undefined) payload.before = beforeDiff;
  if (afterDiff !== undefined) payload.after = afterDiff;
  if (args.meta !== undefined) payload.meta = args.meta;

  await client.tournamentAuditEvent.create({
    data: {
      tournamentId: args.tournamentId,
      type: args.type,
      severity: entry.severity,
      actorKind,
      actorUserId,
      actorLabel,
      entityType: args.entity?.type ?? null,
      entityId: args.entity?.id ?? null,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
}

export const AUDIT_SAMPLE_CAP = 50;
