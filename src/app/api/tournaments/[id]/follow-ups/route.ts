import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { Prisma } from "@/generated/prisma/client";
import { authed, isUniqueViolation, parseBody, pass, route } from "@/lib/api/route";
import { getStageNameTranslator } from "@/lib/api/stage-name-translator";
import { logAudit, userActor } from "@/lib/audit";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { createFollowUp, followUpTournamentData } from "@/lib/follow-up/create";
import { loadFollowUps } from "@/lib/follow-up/load";
import { ensureImplicitStage } from "@/lib/stages/ensure-stage";
import { defaultStageName } from "@/lib/stages/mapping";
import { isTeamTournament } from "@/lib/tournament-types";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { followUpCreateSchema, followUpRulesSchema } from "@/lib/validations/follow-up";

type Params = { id: string };
const INVALID = { ns: "common", key: "validationFailed" } as const;

/**
 * The further stages of a tournament (docs/plans/follow-up-stages-and-wam-groups.md):
 * the table, the rules "place → stage" and the stages themselves.
 */
export const GET = route<Params>("GET /api/tournaments/[id]/follow-ups", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentAccess(id, { readsOnlyThisTournament: true }));
  return NextResponse.json(await loadFollowUps(id));
});

/** Add a stage: a tournament of its own, empty until the transfer. */
export const POST = route<Params>("POST /api/tournaments/[id]/follow-ups", { ns: "common", validation: INVALID }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const input = await parseBody(request, followUpCreateSchema, INVALID);
  const source = await db.tournament.findUniqueOrThrow({ where: { id }, include: { event: { select: { kind: true } } } });
  const t = await getTranslations("followUp");
  if (isTeamTournament(input.type) !== isTeamTournament(source.type)) {
    return NextResponse.json({ error: t("otherKind") }, { status: 400 });
  }
  const { event, ...row } = source;
  const write = (data: ReturnType<typeof followUpTournamentData>) =>
    db.$transaction(async (tx) => {
      const created = await createFollowUp(tx, row, data, event?.kind === "LEAGUE_SEASON" ? null : row.eventId);
      await logAudit(
        { tournamentId: id, actor: userActor(session), type: "TOURNAMENT_SETTINGS_UPDATED", entity: { type: "tournament", id }, meta: { action: "followUpCreated", stage: input.name } },
        tx,
      );
      return created;
    }, TOURNAMENT_WRITE_TX);
  const data = followUpTournamentData(row, input);
  // Two stages of one name: the second address gets a suffix.
  const target = await write(data).catch((err: unknown) => {
    if (!isUniqueViolation(err)) throw err;
    return write({ ...data, publicSlug: `${data.publicSlug}-${crypto.randomUUID().slice(0, 6)}` });
  });
  await ensureImplicitStage(target, undefined, defaultStageName(await getStageNameTranslator(request.headers)));
  return NextResponse.json({ id: target.id }, { status: 201 });
});

/** Save the rules. */
export const PUT = route<Params>("PUT /api/tournaments/[id]/follow-ups", { ns: "common" }, async (request, { id }) => {
  const { permission } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { rules } = await parseBody(request, followUpRulesSchema, INVALID);
  const own = new Set((await db.tournamentFollowUp.findMany({ where: { sourceId: id }, select: { targetId: true } })).map((l) => l.targetId));
  const kept = rules.filter((r) => r.targetId === null || own.has(r.targetId)) as unknown as Prisma.InputJsonValue;
  await db.tournamentFollowUpPlan.upsert({ where: { tournamentId: id }, create: { tournamentId: id, rules: kept }, update: { rules: kept } });
  return NextResponse.json({ ok: true });
});
