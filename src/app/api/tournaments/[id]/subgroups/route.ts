import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { subgroupNameSchema } from "@/lib/validations/subgroup";
import {
  requireTournamentAccess,
  requireTournamentReadAccess,
  requireConfigPermission,
} from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, isUniqueViolation, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string };

/** Shared list shape: subgroups with their members, stable order. */
async function listSubgroups(tournamentId: string) {
  return db.subgroup.findMany({
    where: { tournamentId },
    include: {
      players: {
        select: { id: true, name: true, startingRank: true },
        orderBy: { startingRank: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

export const GET = route<Params>(
  "GET /api/tournaments/[id]/subgroups",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    return NextResponse.json(await listSubgroups(id));
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/subgroups",
  {
    ns: "common",
    onError: async (error) => {
      // Unique (tournamentId, name) violation → conflict, not a server error.
      if (error instanceof Error && isUniqueViolation(error)) {
        const tApi = await getTranslations("tournamentApi");
        return NextResponse.json(
          { error: tApi("subgroupNameTaken") },
          { status: 409 }
        );
      }
    },
  },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const { name } = await parseBody(request, subgroupNameSchema, {
      ns: "apiError",
      key: "invalidInput",
    });

    const subgroup = await db.$transaction(async (tx) => {
      const created = await tx.subgroup.create({
        data: { tournamentId: id, name },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "SUBGROUP_CREATED",
          entity: { type: "subgroup", id: created.id },
          after: { name: created.name },
        },
        tx,
      );
      return created;
    });

    return NextResponse.json(subgroup, { status: 201 });
  },
);
