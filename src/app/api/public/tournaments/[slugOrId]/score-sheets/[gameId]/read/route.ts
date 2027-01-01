import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { parseBody, route } from "@/lib/api/route";
import { consumeRateLimit } from "@/lib/rate-limit";
import { entriesFromWords, sheetReader } from "@/lib/score-sheets/reader";
import { loadOwnSheets, photosOf } from "@/lib/score-sheets/store";
import { sheetVisitor } from "../../_actions/shared";

const bodySchema = z.object({ playerId: z.string().min(1), gameNo: z.number().int().min(1).max(20) });

/** Reads the visitor's own photos. Nothing is saved: the player checks what was read first. */
export const POST = route<{ slugOrId: string; gameId: string }>("POST /api/public/tournaments/[slugOrId]/score-sheets/[gameId]/read", { ns: "apiError" }, async (request, { slugOrId, gameId }) => {
  const t = await getTranslations("apiError");
  const reader = sheetReader();
  if (!reader) return NextResponse.json({ error: t("sheetNoReader") }, { status: 503 });
  const { tournament, players } = await sheetVisitor(slugOrId);
  const { playerId, gameNo } = await parseBody(request, bodySchema, { ns: "apiError", key: "invalidData" });
  const own = players.has(playerId) ? (await loadOwnSheets(tournament.id, new Set([playerId]))).find((s) => s.game.id === gameId && s.game.no === gameNo) : undefined;
  if (!own) return NextResponse.json({ error: t("sheetNotYours") }, { status: 403 });
  if (!own.sheet || own.sheet.photos.length === 0) return NextResponse.json({ error: t("imageUploadEmpty") }, { status: 409 });
  if (!(await consumeRateLimit(`score-sheet-read:${playerId}`, 20, 60 * 60_000)).allowed) return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
  return NextResponse.json(entriesFromWords(await reader.read(await photosOf(own.sheet.id)), own.sheet.letters));
});
