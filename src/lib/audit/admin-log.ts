import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { AdminAuditEventType } from "@/generated/prisma/enums";
import { db } from "@/lib/db";

type Executor = PrismaClient | Prisma.TransactionClient;

export interface LogAdminAuditArgs {
  type: AdminAuditEventType;
  actor: { id: string; email: string };
  target?: { id: string; email: string } | null;
  payload?: Record<string, unknown>;
}

/**
 * Append a row to the system-level admin audit log (user management,
 * impersonation, admin-initiated password resets). Counterpart of
 * `logAudit()` for events that have no tournament scope.
 *
 * Pass a transaction client when the audit must commit atomically with the
 * underlying mutation. Emails are denormalized on purpose — the trail must
 * survive deletion of either account.
 */
export async function logAdminAudit(
  args: LogAdminAuditArgs,
  tx?: Executor,
): Promise<void> {
  const client = tx ?? db;
  await client.adminAuditEvent.create({
    data: {
      type: args.type,
      actorUserId: args.actor.id,
      actorEmail: args.actor.email,
      targetUserId: args.target?.id ?? null,
      targetEmail: args.target?.email ?? null,
      payload: (args.payload ?? {}) as Prisma.InputJsonValue,
    },
  });
}
