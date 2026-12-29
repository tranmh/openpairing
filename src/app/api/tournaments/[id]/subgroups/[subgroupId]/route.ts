import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { subgroupNameSchema } from "@/lib/validations/subgroup";
import {
  requireTournamentAccess,
  requireConfigPermission,
} from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, isRecordNotFound, isUniqueViolation, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string; subgroupId: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/subgroups/[subgroupId]",
  {
    ns: "common",
    onError: async (error) => {
      if (error instanceof Error && isUniqueViolation(error)) {
        const tApi = await getTranslations("tournamentApi");
        return NextResponse.json(
          { error: tApi("subgroupNameTaken") },
          { status: 409 }
        );
      }
      if (isRecordNotFound(error)) {
        const tApi = await getTranslations("tournamentApi");
        return NextResponse.json(
          { error: tApi("subgroupNotFound") },
          { status: 404 }
        );
      }
    },
  },
  async (request, { id, subgroupId }) => {
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const { name } = await parseBody(request, subgroupNameSchema, {
      ns: "apiError",
      key: "invalidInput",
    });

    const existing = await db.subgroup.findUnique({
      where: { id: subgroupId, tournamentId: id },
      select: { name: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: tApi("subgroupNotFound") },
        { status: 404 }
      );
    }

    const updated = await db.$transaction(async (tx) => {
      const subgroup = await tx.subgroup.update({
        where: { id: subgroupId, tournamentId: id },
        data: { name },
      });
      if (subgroup.name !== existing.name) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "SUBGROUP_UPDATED",
            entity: { type: "subgroup", id: subgroupId },
            before: { name: existing.name },
            after: { name: subgroup.name },
          },
          tx,
        );
      }
      return subgroup;
    });

    return NextResponse.json(updated);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/subgroups/[subgroupId]",
  {
    ns: "common",
    onError: async (error) => {
      if (isRecordNotFound(error)) {
        const tApi = await getTranslations("tournamentApi");
        return NextResponse.json(
          { error: tApi("subgroupNotFound") },
          { status: 404 }
        );
      }
    },
  },
  async (_request, { id, subgroupId }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    await db.$transaction(async (tx) => {
      const before = await tx.subgroup.findUnique({
        where: { id: subgroupId, tournamentId: id },
        select: { name: true, players: { select: { id: true } } },
      });
      // Deleting nulls the members' subgroupId via ON DELETE SET NULL.
      await tx.subgroup.delete({
        where: { id: subgroupId, tournamentId: id },
      });
      if (before) {
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "SUBGROUP_DELETED",
            entity: { type: "subgroup", id: subgroupId },
            before: {
              name: before.name,
              playerIds: before.players.map((p) => p.id),
            },
          },
          tx,
        );
      }
    });

    return NextResponse.json({ success: true });
  },
);
