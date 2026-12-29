import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { buildBackupJson } from "@/lib/backup";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";

// Returns a raw JSON download; route() passes it through untouched.
export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/export/backup",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentAccess(id));

    const backup = await buildBackupJson(id);

    if (!backup) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    const filename = `${backup.tournament.name.replace(/[^a-zA-Z0-9]/g, "_")}_backup.json`;

    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  },
);
