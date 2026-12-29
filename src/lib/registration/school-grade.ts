/**
 * The school grade (Klassenstufe) of a public registration (F-B1, altbach-day
 * follow-up).
 *
 * A school tournament (`Tournament.isSchoolTournament`) asks every registrant
 * for the grade — the individual form and each player of a team captain's
 * roster — and approving the registration carries it into
 * `Player.klassenstufe`, the field the GRADE categories and the school exports
 * read. A tournament that is not a school tournament keeps no grade: one sent
 * anyway is dropped at submission.
 *
 * The public forms require the grade; the server does not refuse a
 * registration without one (an older link, the MCP or the plain API): the
 * arbiter can still enter it in the player's edit form.
 */
import type { z } from "zod";

/** Zod issue message of a missing grade; the forms show their translated text. */
export const GRADE_REQUIRED = "gradeRequired";

/** The grade a registration keeps: trimmed, only for a school tournament. */
export function gradeForTournament(
  grade: string | null | undefined,
  isSchoolTournament: boolean,
): string | undefined {
  if (!isSchoolTournament) return undefined;
  const trimmed = grade?.trim();
  return trimmed ? trimmed : undefined;
}

/** A registration's player row with its grade normalised (see `gradeForTournament`). */
export function withSchoolGrade<T extends object>(player: T, isSchoolTournament: boolean): T {
  const { klassenstufe, ...rest } = player as T & { klassenstufe?: string | null };
  const grade = gradeForTournament(klassenstufe, isSchoolTournament);
  return (grade === undefined ? rest : { ...rest, klassenstufe: grade }) as T;
}

/** `superRefine` of a public form in a school tournament: the grade is required. */
export function requireSchoolGrade(value: object, ctx: z.RefinementCtx) {
  if (!(value as { klassenstufe?: string | null }).klassenstufe?.trim()) {
    ctx.addIssue({ code: "custom", path: ["klassenstufe"], message: GRADE_REQUIRED });
  }
}
