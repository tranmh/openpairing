import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { exit, parseBody, route } from "@/lib/api/route";
import { portalActor, userActor } from "@/lib/audit";
import type { Actor } from "@/lib/audit/actor";
import { db } from "@/lib/db";
import { emailEquals } from "@/lib/email/address";
import { playerIdsOfIdentity } from "@/lib/online/visitor";
import { loadMyRound } from "@/lib/player-reports/my-round";
import { playerReportSchema } from "@/lib/player-reports/rules";
import { reportGame, withdrawPlayer } from "@/lib/player-reports/store";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { fillFreedPlaces } from "@/lib/registration/waitlist";
import { visitorIdentity } from "../online/_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string };

async function visitor(slugOrId: string) {
  const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
  if (!tournament) exit(NextResponse.json({ error: (await getTranslations("apiError"))("tournamentNotFound") }, { status: 404 }));
  const identity = await visitorIdentity(tournament.id);
  // Who left stays in the picture: the address finds active players only.
  const left = identity.email ? await db.player.findMany({ where: { tournamentId: tournament.id, email: emailEquals(identity.email), withdrawnAt: { not: null } }, select: { id: true } }) : [];
  const ids = new Set([...(await playerIdsOfIdentity(tournament.id, identity)), ...left.map((p) => p.id)]);
  // An access slip or the walk-in cookie speaks for a seat in the hall, not for the entry.
  const mayWithdraw = new Set([...(await playerIdsOfIdentity(tournament.id, { ...identity, slip: null, walkIn: null })), ...left.map((p) => p.id)]);
  return { tournament, identity, ids, mayWithdraw };
}

/** The visitor's own players: board, place, clock, the opponent's delay, own reports. */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/my-round", { ns: "apiError" }, async (_request, { slugOrId }) => {
  const { tournament, ids, mayWithdraw } = await visitor(slugOrId);
  return NextResponse.json(await loadMyRound(tournament.id, ids, mayWithdraw), { headers: { "Cache-Control": "no-store" } });
});

/** A report, for one of the visitor's own players only. */
export const POST = route<Params>("POST /api/public/tournaments/[slugOrId]/my-round", { ns: "apiError" }, async (request, { slugOrId }) => {
  const t = await getTranslations("apiError");
  const { tournament, identity, ids, mayWithdraw } = await visitor(slugOrId);
  const body = await parseBody(request, playerReportSchema, { ns: "apiError", key: "invalidData" });
  if (!(body.kind === "WITHDRAW" ? mayWithdraw : ids).has(body.playerId)) return NextResponse.json({ error: t("reportNotYours") }, { status: 403 });
  if (isRunOnSite(tournament)) return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
  if (tournament.status === "COMPLETED") return NextResponse.json({ error: t("tournamentFinishedNoWithdraw") }, { status: 409 });
  if (body.kind === "WITHDRAW") {
    const actor: Actor = identity.email ? portalActor(identity.email) : userActor(identity.userIds[0]);
    const outcome = await withdrawPlayer(tournament.id, body.playerId, body.reason, actor);
    if (outcome !== "ok") return NextResponse.json({ error: t(outcome === "already" ? "alreadyWithdrawn" : "playerNotFound") }, { status: outcome === "already" ? 409 : 404 });
    await fillFreedPlaces(tournament.id);
  } else {
    const outcome = await reportGame(tournament.id, body);
    if (outcome === "notFound") return NextResponse.json({ error: t("reportNotYours") }, { status: 404 });
    if (outcome !== "ok") return NextResponse.json({ error: t(outcome === "over" ? "reportGameOver" : "reportAlready") }, { status: 409 });
  }
  return NextResponse.json(await loadMyRound(tournament.id, ids, mayWithdraw));
});
