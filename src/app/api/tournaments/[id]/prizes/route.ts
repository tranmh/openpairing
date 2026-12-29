import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { prizeConfigListSchema } from "@/lib/validations/prize";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, pass, route } from "@/lib/api/route";
import { ApiError } from "@/lib/api-error";
import { lockTournamentRow } from "@/lib/rounds/lock";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/prizes",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const prizes = await db.prizeConfig.findMany({
      where: { tournamentId: id },
      orderBy: { place: "asc" },
    });

    return NextResponse.json(prizes);
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/prizes",
  { ns: "common" },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));
    const data = await parseBody(request, prizeConfigListSchema, { ns: "apiError", key: "invalidInput" });

    await db.$transaction(async (tx) => {
      // The Tournament row first, as the categories PUT does: a categories
      // save running at the same time either finished before (the ids below
      // are its rows) or starts after (and keeps these prizes by row).
      await lockTournamentRow(tx, id);
      const before = await tx.prizeConfig.findMany({
        where: { tournamentId: id },
        orderBy: { place: "asc" },
        select: { place: true, amount: true },
      });
      // Category prizes (D6.3): only the categories the body names change.
      const categoryPrizes = data.categoryPrizes ?? [];
      let categoryBefore: { categoryId: string; amounts: number[] }[] = [];
      if (categoryPrizes.length > 0) {
        const categories = await tx.categoryConfig.findMany({
          where: { tournamentId: id, id: { in: categoryPrizes.map((c) => c.categoryId) } },
          select: { id: true, prizeAmounts: true },
        });
        if (categories.length !== categoryPrizes.length) {
          throw new ApiError(400, "prizeCategoryUnknown", "PRIZE_CATEGORY_UNKNOWN");
        }
        categoryBefore = categories.map((c) => ({ categoryId: c.id, amounts: c.prizeAmounts ?? [] }));
        for (const entry of categoryPrizes) {
          await tx.categoryConfig.update({
            where: { id: entry.categoryId },
            data: { prizeAmounts: entry.amounts },
          });
        }
      }
      await tx.prizeConfig.deleteMany({ where: { tournamentId: id } });

      if (data.prizes.length > 0) {
        await tx.prizeConfig.createMany({
          data: data.prizes.map((p) => ({
            tournamentId: id,
            place: p.place,
            amount: p.amount,
          })),
        });
      }
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "PRIZE_CONFIG_UPDATED",
          entity: { type: "tournament", id },
          before: { prizes: before, ...(categoryPrizes.length > 0 ? { categoryPrizes: categoryBefore } : {}) },
          after: { prizes: data.prizes, ...(categoryPrizes.length > 0 ? { categoryPrizes } : {}) },
        },
        tx,
      );
    });

    const prizes = await db.prizeConfig.findMany({
      where: { tournamentId: id },
      orderBy: { place: "asc" },
    });

    return NextResponse.json(prizes);
  },
);
