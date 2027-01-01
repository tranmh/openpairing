import JSZip from "jszip";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { authed, blocked, route, validate } from "@/lib/api/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { fileStem } from "@/lib/export/format-files";
import { loadFormatFiles } from "@/lib/export/format-files-load";
import { db } from "@/lib/db";
import { testCopyRatingExportBlock } from "@/lib/test-copy";
import { MATCH_FORMATS } from "@/lib/match-format/sections";

const querySchema = z.object({
  format: z.enum([...MATCH_FORMATS, "ALL"]).default("ALL"),
  // FIDE waived the rule on games played after a match was won.
  afterDecision: z.enum(["0", "1"]).default("0"),
  check: z.enum(["0", "1"]).default("0"),
});

/**
 * GET — the TRF files of the formats played (docs/plans/match-formats.md): one
 * (`?format=RAPID`) or all as a zip (`ALL`). `?check=1` answers JSON instead:
 * the files, the players with missing data and the games left out because the
 * match was won before them.
 */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/export/formats", { ns: "apiError" }, async (request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const { format, afterDecision, check } = validate(querySchema, params, { ns: "apiError", key: "validationFailed" });
  // A test copy is never exported for rating.
  const { isTestCopy, testCopyOfId } = await db.tournament.findUniqueOrThrow({ where: { id }, select: { isTestCopy: true, testCopyOfId: true } });
  if (isTestCopy) blocked(testCopyRatingExportBlock(testCopyOfId), id);
  const loaded = await loadFormatFiles(id, { includeAfterDecision: afterDecision === "1" });
  if (check === "1") {
    return NextResponse.json({
      afterDecision: loaded?.afterDecision ?? 0,
      files: (loaded?.files ?? []).map(({ content: _content, ...file }) => file),
    });
  }
  const files = (loaded?.files ?? []).filter((f) => format === "ALL" || f.format === format);
  if (files.length === 0) return new Response((await getTranslations("tournamentApi"))("noFormatGames"), { status: 404 });
  if (format !== "ALL") return download(files[0].content, "text/plain; charset=utf-8", files[0].fileName);
  const zip = new JSZip();
  for (const f of files) zip.file(f.fileName, f.content);
  const stem = files[0].fileName.slice(0, files[0].fileName.lastIndexOf("_"));
  return download(await zip.generateAsync({ type: "blob" }), "application/zip", `${stem || fileStem("")}_TRF.zip`);
});

function download(body: BodyInit, type: string, fileName: string): Response {
  return new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${fileName}"` } });
}
