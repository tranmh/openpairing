import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { ingestFeedCreateSchema } from "@/lib/validations/ingest-feed";
import { authed, parseBody, route } from "@/lib/api/route";

// SUPER_ADMIN-only: ingest feeds reach out to third-party services and control
// what gets republished on the hub.
export const GET = route(
  "GET /api/admin/ingest-feeds",
  { ns: "apiError" },
  async () => {
    authed(await requireSuperAdmin());

    const feeds = await db.ingestFeed.findMany({ orderBy: { createdAt: "desc" } });
    return NextResponse.json({ feeds });
  },
);

export const POST = route(
  "POST /api/admin/ingest-feeds",
  { ns: "apiError" },
  async (request) => {
    authed(await requireSuperAdmin());

    const data = await parseBody(request, ingestFeedCreateSchema, {
      ns: "apiError",
      key: "invalidData",
    });

    const feed = await db.ingestFeed.create({ data });
    return NextResponse.json({ feed }, { status: 201 });
  },
);
