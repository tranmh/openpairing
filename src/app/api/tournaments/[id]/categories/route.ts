import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { categoryConfigPutSchema } from "@/lib/validations/category";
import { categoryHasLowerBound } from "@/lib/category/predicate";
import type { CategoryType } from "@/generated/prisma/client";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, pass, route } from "@/lib/api/route";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { planCategorySave } from "@/lib/category/save-plan";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/categories",
  { ns: "common" },
  async (_request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const configs = await db.categoryConfig.findMany({
      where: { tournamentId: id },
      orderBy: [{ type: "asc" }, { priority: "asc" }],
      select: {
        id: true,
        type: true,
        name: true,
        maxValue: true,
        minValue: true,
        priority: true,
        genderFilter: true,
        prizeAmounts: true,
      },
    });

    return NextResponse.json(configs);
  },
);

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/categories",
  { ns: "common" },
  async (request, { id }) => {
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));

    const validated = await parseBody(request, categoryConfigPutSchema, {
      ns: "common",
      key: "validationFailed",
    });

    await db.$transaction(async (tx) => {
      // The Tournament row first: the prizes PUT takes it too, so the two
      // writers of `prizeAmounts` run one after the other and neither works
      // from rows the other changed meanwhile.
      await lockTournamentRow(tx, id);
      const before = await tx.categoryConfig.findMany({
        where: { tournamentId: id },
        orderBy: [{ type: "asc" }, { priority: "asc" }],
        select: {
          id: true,
          type: true,
          name: true,
          maxValue: true,
          minValue: true,
          priority: true,
          genderFilter: true,
          prizeAmounts: true,
        },
      });
      // Rows are kept by identity (id, else type + name), so a rename, a
      // type change or a reorder keeps the category's prizes (D6.3).
      const plan = planCategorySave(before, validated.categories);
      const rowData = (item: (typeof validated.categories)[number], prizeAmounts: number[]) => ({
        type: item.type as CategoryType,
        name: item.name,
        maxValue: item.maxValue,
        // The lower bound of a RATING band or a GRADE range; AGE / AGE_MIN have none.
        minValue: categoryHasLowerBound(item.type) ? (item.minValue ?? null) : null,
        priority: item.priority,
        genderFilter: item.genderFilter ?? null,
        prizeAmounts,
      });
      if (plan.deleted.length > 0) {
        await tx.categoryConfig.deleteMany({ where: { tournamentId: id, id: { in: plan.deleted.map((d) => d.id) } } });
      }
      // (tournamentId, type, name) is unique: renamed rows are parked under
      // their own id first, so two categories swapping names never collide.
      for (const u of plan.updates.filter((u) => u.renamed)) {
        await tx.categoryConfig.update({ where: { id: u.id }, data: { name: `~parked~${u.id}` } });
      }
      for (const u of plan.updates) {
        await tx.categoryConfig.update({ where: { id: u.id }, data: rowData(u.item, u.prizeAmounts) });
      }
      for (const c of plan.creates) {
        await tx.categoryConfig.create({ data: { tournamentId: id, ...rowData(c.item, c.prizeAmounts) } });
      }
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "CATEGORY_CONFIG_UPDATED",
          entity: { type: "tournament", id },
          before: { categories: before },
          after: { categories: validated.categories },
        },
        tx,
      );
    });

    const updated = await db.categoryConfig.findMany({
      where: { tournamentId: id },
      orderBy: [{ type: "asc" }, { priority: "asc" }],
    });

    return NextResponse.json(updated);
  },
);
