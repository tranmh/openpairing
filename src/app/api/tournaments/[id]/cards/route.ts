import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { authed, route, validate } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { printedLocale } from "@/lib/fees/receipt";
import { cardQuerySchema, cardSheet } from "@/lib/hall/cards";
import { cardsPdf, type Card } from "@/lib/hall/cards-pdf";
import { expectedTableCount, loadHallRound } from "@/lib/hall/tables";
import { pdfResponse } from "@/lib/pdf/response";
import { renderStageRoundLabel } from "@/lib/stages/round-label";

/** Name badges, the table cards of a round or cards with the number only, as PDF. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/cards", { ns: "common" }, async (request, { id }) => {
  authed(await requireTournamentAccess(id));
  const query = validate(cardQuerySchema, Object.fromEntries(new URL(request.url).searchParams), { ns: "apiError", key: "invalidData" });
  const tErr = await getTranslations("apiError");
  if (cardSheet(query.width, query.height).max === 0) return NextResponse.json({ error: tErr("invalidData") }, { status: 400 });
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, select: { name: true } });
  const chosen = query.players && new Set((await db.player.findMany({ where: { tournamentId: id, startingRank: { in: query.players } }, select: { id: true } })).map((p) => p.id));
  const t = await getTranslations({ locale: printedLocale(await getLocale()), namespace: "cards" });
  let cards: Card[];
  if (query.kind === "badges") {
    const players = await db.player.findMany({ where: { tournamentId: id, ...(chosen ? { id: { in: [...chosen] } } : { active: true }) }, orderBy: { name: "asc" }, select: { name: true, club: true } });
    cards = players.map((p) => ({ kind: "badge", ...p, tournament: tournament.name }));
  } else if (query.kind === "numbers") {
    const round = query.to ? null : await loadHallRound(id, query.round);
    const from = query.from ?? 1;
    const to = query.to ?? (round ? Math.max(0, ...round.tables.map((table) => table.number)) : await expectedTableCount(id));
    cards = Array.from({ length: Math.min(2000, Math.max(0, to - from + 1)) }, (_, i) => ({ kind: "number", number: from + i }));
  } else {
    const round = await loadHallRound(id, query.round);
    const tRoot = await getTranslations({ locale: printedLocale(await getLocale()) });
    const label = !round ? "" : round.label ? renderStageRoundLabel(round.label, tRoot) : t("round", { round: round.round });
    cards = (round?.tables ?? [])
      .filter((table) => !chosen || chosen.has(table.white.id) || chosen.has(table.black.id))
      .sort((a, b) => a.number - b.number)
      .map((table) => ({ kind: "table", number: table.number, tournament: tournament.name, round: label, white: table.white, black: table.black }));
  }
  if (cards.length === 0) return NextResponse.json({ error: tErr("cardsNone") }, { status: 404 });
  return pdfResponse(await cardsPdf(`${tournament.name} – ${t(query.kind)}`, cards, query), `${query.kind}.pdf`);
});
