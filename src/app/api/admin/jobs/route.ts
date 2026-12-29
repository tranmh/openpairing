import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const GET = route(
  "GET /api/admin/jobs",
  { ns: "common" },
  async (request) => {
    authed(await requireAdmin());

    const { searchParams } = new URL(request.url);
    const kind = searchParams.get("kind");
    const rawLimit = parseInt(searchParams.get("limit") ?? "", 10);
    const limit = Math.min(
      Math.max(Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT, 1),
      MAX_LIMIT,
    );

    const runs = await db.jobRun.findMany({
      where: kind ? { kind } : undefined,
      orderBy: { startedAt: "desc" },
      take: limit,
      select: {
        id: true,
        kind: true,
        trigger: true,
        status: true,
        startedAt: true,
        finishedAt: true,
        error: true,
        metadata: true,
        triggeredBy: { select: { id: true, name: true, email: true } },
      },
    });

    return NextResponse.json({ runs });
  },
);
