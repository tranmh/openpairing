import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { tiebreakConfigPutSchema } from "@/lib/validations/tiebreak";
import type { TiebreakType } from "@/generated/prisma/client";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/tiebreaks",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const configs = await db.tiebreakConfig.findMany({
      where: { tournamentId: id },
      orderBy: { priority: "asc" },
      select: {
        id: true,
        tiebreakType: true,
        priority: true,
        parameters: true,
      },
    });

    return NextResponse.json(configs);
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/tiebreaks",
  { ns: "common" },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const validated = await parseBody(request, tiebreakConfigPutSchema, {
      ns: "common",
      key: "validationFailed",
    });

    // Replace all tiebreak configs in a transaction
    await db.$transaction(async (tx) => {
      const before = await tx.tiebreakConfig.findMany({
        where: { tournamentId: id },
        orderBy: { priority: "asc" },
        select: { tiebreakType: true, priority: true, parameters: true },
      });
      await tx.tiebreakConfig.deleteMany({ where: { tournamentId: id } });

      if (validated.tiebreaks.length > 0) {
        await tx.tiebreakConfig.createMany({
          data: validated.tiebreaks.map((item) => ({
            tournamentId: id,
            tiebreakType: item.type as TiebreakType,
            priority: item.priority,
            parameters: (item.parameters ?? undefined) as undefined | Record<string, string | number | boolean | null>,
          })),
        });
      }
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "TIEBREAK_CONFIG_UPDATED",
          entity: { type: "tournament", id },
          before: { tiebreaks: before },
          after: { tiebreaks: validated.tiebreaks },
        },
        tx,
      );
    });

    // Return the updated config
    const updated = await db.tiebreakConfig.findMany({
      where: { tournamentId: id },
      orderBy: { priority: "asc" },
    });

    // Bust the Next.js server cache for pages that render this config.
    // Without this the edit page (a Server Component) keeps serving the
    // previous initialConfig on reload — the save looks broken to the user.
    // Standings pages also surface tiebreak ordering/columns, so revalidate
    // those too. Conservative scope: only the routes that demonstrably read
    // TiebreakConfig.
    revalidatePath(`/tournaments/${id}/edit`);
    revalidatePath(`/tournaments/${id}/standings`);
    revalidatePath(`/public/tournaments/${id}`);

    return NextResponse.json(updated);
  },
);
