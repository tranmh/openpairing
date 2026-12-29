/**
 * The explanation of a refused SWT overwrite (A2b): what was found (the
 * planner's `variant` sentence), which rows (as the file and this tournament
 * name them), what file is expected and what to do. Pure: the caller hands
 * in the translate functions (namespace `swtExplain`, and the tournament
 * type labels), like `renderSwtExplanation` in src/lib/parsers/swt/explain.ts.
 */
import type { WorkaroundId } from "@/lib/blocks/definitions";
import type { ExplainTranslate } from "@/lib/parsers/swt/explain";
import type { OverwriteRefusal } from "./overwrite-plan";

/** Every variant the planner produces, for the key test. */
export const OVERWRITE_REFUSAL_VARIANTS = [
  "duplicateIdInFile",
  "duplicateIdHere",
  "oneFileRowManyHere",
  "manyFileRowsOneHere",
  "duplicateTeamInFile",
  "duplicateTeamHere",
  "individualIntoTeam",
  "teamIntoIndividual",
  "swissIntoRoundRobin",
  "roundRobinIntoSwiss",
  "boardCount",
  "type",
  "multiStage",
  "converted",
  "feed",
  "noPlayers",
] as const;

/** Params naming an identifier field (`fideId`, …): shown as `swtExplain.field.<value>`. */
const FIELD_PARAMS = new Set(["field"]);
/** Params naming a tournament type: shown with the type label. */
const TYPE_PARAMS = new Set(["type", "fileType"]);

export interface RenderedOverwriteRefusal {
  code: OverwriteRefusal["code"];
  variant: string;
  /** The sentence of what was found (the block reason's `{detail}`). */
  detail: string;
  /** The rows concerned, "Name (file, no. 3)" / "Name (here, no. 5)". */
  rows: string[];
  expected: string;
  whatToDo: string;
}

function whatToDoKey(r: OverwriteRefusal): string {
  if (r.variant === "duplicateIdHere") return "overwrite.whatToDo.SWT_OVERWRITE_AMBIGUOUS_HERE";
  // The same name twice here, once in the file: only a fix here helps (the file is already right).
  if (r.variant === "oneFileRowManyHere") return "overwrite.whatToDo.SWT_OVERWRITE_AMBIGUOUS_TWICE_HERE";
  // The same name twice in the file, once here: data added only in SwissChess does not reach the row here.
  if (r.variant === "manyFileRowsOneHere") return "overwrite.whatToDo.SWT_OVERWRITE_AMBIGUOUS_TWICE_IN_FILE";
  if (r.variant === "duplicateTeamInFile" || r.variant === "duplicateTeamHere") {
    return "overwrite.whatToDo.SWT_OVERWRITE_AMBIGUOUS_TEAM";
  }
  return `overwrite.whatToDo.${r.code}`;
}

/** The workarounds a refusal offers: the player list where the fix is here, else a new import. */
export function overwriteRefusalWorkarounds(r: OverwriteRefusal): WorkaroundId[] {
  if (r.code === "SWT_OVERWRITE_EMPTY") return ["openPlayers"];
  if (r.variant === "duplicateIdHere" || r.variant === "duplicateTeamHere" || r.variant === "oneFileRowManyHere") {
    return ["openPlayers", "importSwtAsNewTournament"];
  }
  return ["importSwtAsNewTournament"];
}

export function renderOverwriteRefusal(
  r: OverwriteRefusal,
  t: ExplainTranslate,
  typeLabel: (type: string) => string,
): RenderedOverwriteRefusal {
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(r.params)) {
    if (FIELD_PARAMS.has(k)) params[k] = t(`field.${v}`);
    else if (TYPE_PARAMS.has(k)) params[k] = typeLabel(String(v));
    else params[k] = v;
  }
  const field = typeof params.field === "string" ? params.field : t("field.birthDate");
  return {
    code: r.code,
    variant: r.variant,
    detail: t(`overwrite.variant.${r.variant}`, params),
    rows: (r.rows ?? []).map((row) =>
      t(row.side === "file" ? "overwrite.rowFile" : "overwrite.rowHere", {
        name: row.name,
        number: (row.side === "file" ? row.pairingNumber : row.startingRank) ?? "?",
      }),
    ),
    expected: t(`overwrite.expected.${r.code}`),
    whatToDo: t(whatToDoKey(r), { field }),
  };
}
