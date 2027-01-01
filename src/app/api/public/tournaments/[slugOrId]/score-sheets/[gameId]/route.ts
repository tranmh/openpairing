import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { parseBody, route } from "@/lib/api/route";
import { saveSheet, sheetSchema } from "@/lib/score-sheets/store";
import { sheetVisitor } from "../_actions/shared";

/** Saves the visitor's own sheet; with `publish` the game is confirmed and public. The official result stays as it is. */
export const PUT = route<{ slugOrId: string; gameId: string }>("PUT /api/public/tournaments/[slugOrId]/score-sheets/[gameId]", { ns: "apiError" }, async (request, { slugOrId, gameId }) => {
  const t = await getTranslations("apiError");
  const { tournament, players } = await sheetVisitor(slugOrId);
  const body = await parseBody(request, sheetSchema, { ns: "apiError", key: "invalidData" });
  const outcome = await saveSheet(tournament.id, players, gameId, body);
  if (outcome.ok) return NextResponse.json(outcome.sheet);
  if (outcome.reason === "notYours") return NextResponse.json({ error: t("sheetNotYours") }, { status: 403 });
  return NextResponse.json({ error: t(outcome.reason === "unsettled" ? "sheetUnsettled" : "sheetNoPosition") }, { status: 409 });
});
