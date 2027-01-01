import { readRoundPhases } from "@/lib/round-phases/phases";
import { z } from "zod";
import { readRoundSections, readSections } from "@/lib/match-format/sections";
import {
  refineTournamentForm,
  tournamentFormObject,
  tournamentFormSchema,
  type TournamentFormValues,
} from "./tournament";

/**
 * Validation of a settings PUT (`PUT /api/tournaments/[id]`, Altbach follow-up
 * F-B11). The PUT writes only the fields its body names
 * (`toTournamentUpdateData`), so a partial body is valid by design: the body
 * is validated as the record it would produce — the stored row with the
 * body's fields laid over it. A field the row already has is never required
 * (`{ rrHostPlayerId }` alone saves the simultaneous round-robin host), and
 * the cross-field rules see the stored value of every field the body leaves
 * out instead of `undefined` (`clubProtectionUntilRound` alone on a
 * tournament with club protection on is valid; `clubProtection: false` alone
 * with a stored threshold is not; a changed scoring system is checked against
 * the stored `matchPointsForBye`).
 *
 * Errors: every issue of a field the body names is reported, as before, and
 * so is every cross-field issue the body causes. An issue the stored row
 * already has on a field the body leaves alone (data stored before a rule
 * existed) does not block an unrelated change.
 */

/**
 * Fields whose rule is newer than some stored values (decision D5): a public
 * slug with a hyphen at an end or doubled, a bye worth other than 0 / ½ / 1.
 * Sent back unchanged, they do not block a save (here and in the edit form,
 * `keepStoredValueErrors`), so nobody is forced to move a public URL. Any
 * other stored misfit is still refused when the body sends it (F-B11).
 */
export const STORED_VALUE_TOLERATED = ["publicSlug", "pointsForBye", "pointsForRequestedBye"] as const;

const FORM_SHAPE = tournamentFormObject.shape as Record<string, z.ZodType>;
const FORM_KEYS = Object.keys(FORM_SHAPE);

/**
 * The form values of a stored Tournament row: only the form's keys, dates as
 * ISO strings, and `null` dropped where the field does not accept it.
 */
export function storedTournamentFormValues(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of FORM_KEYS) {
    const value = row[key];
    if (value === undefined) continue;
    if (SECTION_COLUMNS[key]) {
      out[key] = SECTION_COLUMNS[key](value);
      continue;
    }
    if (value instanceof Date) {
      out[key] = value.toISOString();
      continue;
    }
    if (value === null && !FORM_SHAPE[key].safeParse(null).success) continue;
    out[key] = value;
  }
  return out;
}

/** Stored as JSON text, the form has them as a list / a map. */
const SECTION_COLUMNS: Record<string, (value: unknown) => unknown> = {
  matchSections: readSections,
  encounterSections: readSections,
  roundPhases: readRoundPhases,
  koRoundSections: (value) => (value === null ? null : readRoundSections(value)),
};

type Issue = z.core.$ZodIssue;

function signature(issue: { path: PropertyKey[]; code: string; message: string }): string {
  return `${issue.path.map(String).join(".")}|${issue.code}|${issue.message}`;
}

/** The cross-field issues of `data` (the rules alone, no field parsing). */
function crossFieldIssues(data: Record<string, unknown>): Issue[] {
  const issues: Issue[] = [];
  refineTournamentForm(data as TournamentFormValues, {
    addIssue: (issue) => issues.push({ ...issue, input: undefined } as unknown as Issue),
  });
  return issues;
}

/**
 * Validate a settings PUT body against the stored row. Returns the full form
 * values of the merged record; throws a `ZodError` (route() answers 400
 * `{ error, details }`) with the issues the body is responsible for.
 */
export function parseTournamentSettingsUpdate(
  body: Record<string, unknown>,
  stored: Record<string, unknown> | null,
): TournamentFormValues {
  const sent = new Set(Object.keys(body).filter((k) => k in FORM_SHAPE));
  // No stored row (the access guard answers 404 before), or a body that names
  // no form field (JSON null, malformed JSON, `{}`: nothing to change): the
  // body alone, answering the required fields' 400 as before.
  if (!stored || sent.size === 0) return tournamentFormSchema.parse(body);

  const base = storedTournamentFormValues(stored);
  // A field of STORED_VALUE_TOLERATED sent back with exactly its stored value
  // (the edit form sends every field) counts as left alone: a slug "open-" or
  // a bye worth 0.3 stored before its rule existed keeps saving.
  for (const key of STORED_VALUE_TOLERATED) {
    if (sent.has(key) && key in base && body[key] === base[key]) sent.delete(key);
  }
  const sentValues = Object.fromEntries([...sent].map((k) => [k, body[k]]));
  const merged = { ...base, ...sentValues };

  const result = tournamentFormSchema.safeParse(merged);
  if (result.success) return result.data;

  // Issues the stored row has by itself are not this request's fault unless
  // they concern a field the body names.
  const baseline = tournamentFormSchema.safeParse(base);
  const preexisting = new Set(
    baseline.success ? [] : [...baseline.error.issues, ...crossFieldIssues(base)].map(signature),
  );
  const own = (issue: Issue) => sent.has(String(issue.path[0])) || !preexisting.has(signature(issue));
  const issues = result.error.issues.filter(own);
  if (issues.length > 0) throw new z.ZodError(issues);

  // Only pre-existing issues of fields the body leaves alone stopped the
  // parse (a field-level issue skips the cross-field rules): the body's own
  // fields parse one by one, and the rules run on the record they produce.
  const data = { ...base };
  for (const key of sent) data[key] = FORM_SHAPE[key].parse(body[key]);
  const ruleIssues = crossFieldIssues(data).filter(own);
  if (ruleIssues.length > 0) throw new z.ZodError(ruleIssues);
  return data as TournamentFormValues;
}
