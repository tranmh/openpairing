import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { sheetReader } from "@/lib/score-sheets/reader";
import { loadOwnSheets } from "@/lib/score-sheets/store";
import { sheetVisitor } from "./_actions/shared";

export const dynamic = "force-dynamic";

/** The visitor's own games with their score sheets. */
export const GET = route<{ slugOrId: string }>("GET /api/public/tournaments/[slugOrId]/score-sheets", { ns: "apiError" }, async (_request, { slugOrId }) => {
  const { tournament, players } = await sheetVisitor(slugOrId);
  return NextResponse.json({ sheets: await loadOwnSheets(tournament.id, players), reader: sheetReader() !== null }, { headers: { "Cache-Control": "no-store" } });
});
