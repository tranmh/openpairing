import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { authed, exit, parseBody, pass, route } from "@/lib/api/route";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import { logAudit, userActor } from "@/lib/audit";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { ensureImplicitStage } from "@/lib/stages/ensure-stage";
import { groupLabelForIndex, groupLetters, rebuildStageGroups } from "@/lib/stages/groups";
import { isSystem } from "@/lib/tournament-types";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { swissGroupsSchema } from "@/lib/validations/swiss-groups";

type Params = { id: string };

/** PUT — into how many groups a Swiss is split, and how; before its first round. */
export const PUT = route<Params>("PUT /api/tournaments/[id]/swiss-groups", { ns: "common" }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { count, mode, members } = await parseBody(request, swissGroupsSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("stagesApi");
  const refuse = (): never => exit(NextResponse.json({ error: t("pipelineLocked") }, { status: 409 }));
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id } });
  await ensureImplicitStage(tournament);
  const names = await getStageNameTranslator(request.headers);

  await db.$transaction(async (tx) => {
    await lockTournamentRow(tx, id);
    const stages = await tx.stage.findMany({ where: { tournamentId: id } });
    const started = await tx.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });
    if (stages.length !== 1 || !isSystem(stages[0].pairingSystem, "SWISS") || started > 0) refuse();
    const [stage] = stages;
    const config: Record<string, unknown> = { ...(stage.config as object), pairingSystem: "SWISS" };
    delete config.groupCount;
    delete config.groupMode;
    if (count > 1) Object.assign(config, { groupCount: count, groupMode: mode });
    await tx.stage.update({ where: { id: stage.id }, data: { config: config as Prisma.InputJsonValue } });
    await rebuildStageGroups(tx, stage.id, count, (index) => groupLabelForIndex(index, names));
    if (count > 1 && mode === "MANUAL" && members) {
      for (let g = 0; g < count; g++) {
        const ids = Object.entries(members).filter(([, at]) => at === g).map(([player]) => player);
        await tx.player.updateMany({ where: { tournamentId: id, id: { in: ids } }, data: { group: groupLetters(g) } });
      }
      await tx.player.updateMany({ where: { tournamentId: id, id: { notIn: Object.keys(members) } }, data: { group: null } });
    }
    await logAudit(
      { tournamentId: id, actor: userActor(session), type: "TOURNAMENT_SETTINGS_UPDATED", entity: { type: "Stage", id: stage.id }, meta: { action: "swissGroups", count, mode } },
      tx,
    );
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ ok: true });
});
