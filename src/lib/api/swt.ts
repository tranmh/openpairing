/**
 * Route helpers of the two SwissChess `.SWT` routes (create:
 * `POST /api/tournaments/swt-import`; update: `POST
 * /api/tournaments/[id]/swt-import`, docs/plans/jonas-swt-overwrite-
 * remarks-age-class.md, A2b / A4): the explained 400 of a refused file, the
 * explained 409 of a refused or unconfirmed overwrite. The decisions are pure
 * (`explainSwtParseError`, `planSwtOverwrite`, `renderOverwriteRefusal`);
 * these translate them and build the answers.
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import type { BlockInstance } from "@/lib/blocks/response";
import type { OverwriteConfirmation, OverwriteRefusal } from "@/lib/ingest/overwrite-plan";
import { overwriteRefusalWorkarounds, renderOverwriteRefusal, type RenderedOverwriteRefusal } from "@/lib/ingest/overwrite-explain";
import { explainSwtParseError, renderSwtExplanation, SWT_EXPLAIN_NAMESPACE, type ExplainTranslate } from "@/lib/parsers/swt/explain";
import type { SwtParseErrorJson } from "@/lib/parsers/swt/types";

async function explainTranslator(): Promise<ExplainTranslate> {
  const t = await getTranslations(SWT_EXPLAIN_NAMESPACE);
  return (key, params) => (t as unknown as (k: string, p?: Record<string, string | number>) => string)(key, params);
}

/**
 * The 400 of a refused file: `{ error, code, reason, where?, expected,
 * whatToDo, details }` — `details` the decoder's `{ code, message, round?,
 * context? }` (unchanged from before, so older clients keep working).
 */
export async function swtParseRefusalResponse(error: SwtParseErrorJson): Promise<Response> {
  const tApi = await getTranslations("apiError");
  const explained = renderSwtExplanation(explainSwtParseError(error), await explainTranslator());
  return NextResponse.json(
    { error: tApi("invalidSwtFile"), code: error.code, ...explained, details: error },
    { status: 400 },
  );
}

/** Every refusal of a plan in words (the dialog lists them all). */
export async function renderOverwriteRefusals(refusals: OverwriteRefusal[]): Promise<RenderedOverwriteRefusal[]> {
  const t = await explainTranslator();
  const tType = await getTranslations("tournamentType");
  // Every TournamentType has a label (`tournamentType.<TYPE>`).
  const typeLabel = (type: string) => (tType as unknown as (k: string) => string)(type);
  return refusals.map((r) => renderOverwriteRefusal(r, t, typeLabel));
}

/**
 * The class-ii block of a refused overwrite: the first refusal answers (its
 * sentence is the block reason's `{detail}`), every refusal rides along in
 * `refusals`, and the first one's `rows`, `expected` and `whatToDo` at the
 * top level.
 */
export async function overwriteRefusalBlock(refusals: OverwriteRefusal[]): Promise<BlockInstance> {
  const rendered = await renderOverwriteRefusals(refusals);
  const first = rendered[0];
  return {
    code: refusals[0].code,
    error: { ns: "apiError", key: "swtOverwriteRefused" },
    params: { detail: first.detail },
    workarounds: overwriteRefusalWorkarounds(refusals[0]),
    extra: { rows: first.rows, expected: first.expected, whatToDo: first.whatToDo, refusals: rendered },
  };
}

/** The class-i block of a confirmation the request did not acknowledge. */
export function overwriteConfirmationBlock(c: OverwriteConfirmation, extra: Record<string, unknown> = {}): BlockInstance {
  return {
    code: c.code,
    error: { ns: "apiError", key: "swtOverwriteNeedsConfirmation" },
    params: c.params,
    workarounds: c.code === "SWT_OVERWRITE_OTHER_TOURNAMENT" ? ["importSwtAsNewTournament"] : undefined,
    extra,
  };
}
