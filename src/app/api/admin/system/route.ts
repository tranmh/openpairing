import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";

const REQUIRED_ENV_VARS = [
  "DATABASE_URL",
  "NEXTAUTH_URL",
  // NextAuth v5 default name is AUTH_SECRET; legacy NEXTAUTH_SECRET is also
  // honoured (see node_modules/next-auth/lib/env.js). Either present is fine.
  "AUTH_SECRET",
  "DWZ_SYNC_ENABLED",
  "ADMIN_EMAIL",
  "ADMIN_NOTIFICATION_EMAIL",
] as const;

export const GET = route(
  "GET /api/admin/system",
  { ns: "common" },
  async () => {
    // System probe leaks env-var presence — gated behind SUPER_ADMIN so a
    // tournament-running ADMIN can't enumerate the deployment surface.
    authed(await requireSuperAdmin());

    // DB connectivity probe: $queryRaw works even if the schema is unhappy.
    let dbOk = true;
    let dbError: string | null = null;
    try {
      await db.$queryRaw`SELECT 1`;
    } catch (e) {
      dbOk = false;
      dbError = e instanceof Error ? e.message : String(e);
    }

    // Last applied migration (raw query — Prisma doesn't model _prisma_migrations).
    let lastMigration: { name: string; finishedAt: string | null } | null = null;
    try {
      const rows = await db.$queryRaw<
        { migration_name: string; finished_at: Date | null }[]
      >`SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY finished_at DESC NULLS LAST LIMIT 1`;
      if (rows.length > 0) {
        lastMigration = {
          name: rows[0].migration_name,
          finishedAt: rows[0].finished_at?.toISOString() ?? null,
        };
      }
    } catch {
      // Best-effort.
    }

    // Most recent run per kind.
    const kinds = ["DWZ_SYNC", "DB_BACKUP", "BACKUP_PURGE"] as const;
    const lastRunByKind = await Promise.all(
      kinds.map(async (kind) => {
        const last = await db.jobRun.findFirst({
          where: { kind },
          orderBy: { startedAt: "desc" },
          select: {
            id: true,
            status: true,
            trigger: true,
            startedAt: true,
            finishedAt: true,
          },
        });
        return [kind, last] as const;
      }),
    );

    // Env-var presence (boolean only; never leak the values).
    const envPresence: Record<string, boolean> = {};
    for (const key of REQUIRED_ENV_VARS) {
      if (key === "AUTH_SECRET") {
        envPresence[key] = Boolean(
          process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
        );
      } else {
        envPresence[key] = Boolean(process.env[key]);
      }
    }

    return NextResponse.json({
      db: { ok: dbOk, error: dbError },
      lastMigration,
      jobs: Object.fromEntries(
        lastRunByKind.map(([kind, last]) => [
          kind,
          last
            ? {
                ...last,
                startedAt: last.startedAt.toISOString(),
                finishedAt: last.finishedAt?.toISOString() ?? null,
              }
            : null,
        ]),
      ),
      env: envPresence,
      runtime: {
        nodeEnv: process.env.NODE_ENV ?? "unknown",
        now: new Date().toISOString(),
      },
    });
  },
);
