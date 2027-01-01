import { mainIdOf } from "@/lib/follow-up/links";
import { writeBoardOffsets } from "@/lib/follow-up/board-offsets";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, pass, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { loadFollowUps } from "@/lib/follow-up/load";
import { bySeed } from "@/lib/follow-up/rules";
import { fillFollowUp } from "@/lib/follow-up/transfer";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { followUpTransferSchema } from "@/lib/validations/follow-up";

type Params = { id: string };

/**
 * POST — put the entrants into the further stages, as the preview showed
 * them. Stages with a round are left alone, and so is everybody in them.
 */
export const POST = route<Params>("POST /api/tournaments/[id]/follow-ups/transfer", { ns: "common" }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { assignments } = await parseBody(request, followUpTransferSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("followUp");
  const refuse = (error: string): never => exit(NextResponse.json({ error }, { status: 409 }));

  const view = (await loadFollowUps(id))!;
  if (!view.finished) refuse(t("notFinished"));
  const entrants = new Map(view.entrants.map((e) => [e.id, e]));
  const finals = new Map(view.finals.map((f) => [f.id, f]));
  const locked = (entrantId: string) => finals.get(view.transferred[entrantId]?.targetId ?? "")?.started === true;
  const open = assignments.filter((a) => !finals.get(a.targetId)?.started);
  if (
    new Set(assignments.map((a) => a.id)).size !== assignments.length ||
    assignments.some((a) => !entrants.has(a.id) || !finals.has(a.targetId)) ||
    open.some((a) => locked(a.id))
  ) {
    refuse(t("changedMeanwhile"));
  }

  const targets = view.finals.filter((f) => !f.started);
  for (const f of targets) pass(await requireConfigPermission(authed(await requireTournamentAccess(f.id)).permission));
  const mainId = await mainIdOf(id);
  await db.$transaction(async (tx) => {
    for (const f of [...targets].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const seeded = open.filter((a) => a.targetId === f.id).sort((a, b) => bySeed(entrants.get(a.id)!, entrants.get(b.id)!));
      const filled = await fillFollowUp(tx, id, f.id, seeded.map((a) => ({ id: a.id, bracket: f.doubleElimination ? (a.bracket ?? null) : null })));
      if (!filled) refuse(t("changedMeanwhile"));
    }
    await writeBoardOffsets(tx, mainId);
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        meta: { action: "followUpTransfer", stages: targets.map((f) => ({ name: f.name, entrants: open.filter((a) => a.targetId === f.id).length })) },
      },
      tx,
    );
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ ok: true });
});
