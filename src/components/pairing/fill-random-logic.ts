/**
 * Pure decisions of "Fill with random results" (test copies only,
 * docs/plans/arbiter-flexibility.md, Phase 6).
 */

/** The body the dialog sends (see src/lib/validations/fill-random.ts). */
export interface FillRandomRequest {
  seed?: number;
  drawRate?: number;
  overwrite?: boolean;
  realTournament?: boolean;
}

/** The button shows only on a test copy, for a paired round with games open, never read-only. */
export function canFillRandom(args: {
  isTestCopy: boolean;
  readOnly: boolean;
  status: string | null | undefined;
}): boolean {
  return args.isTestCopy && !args.readOnly && (args.status === "PAIRED" || args.status === "IN_PROGRESS");
}

export const DEFAULT_DRAW_PERCENT = 30;

/**
 * The form's values as the request body: the draw rate as a share of 1,
 * an empty seed left out (the server draws one), `overwrite` only when set.
 * `null` when a value is out of range (the dialog keeps the button disabled).
 */
export function fillRandomRequest(form: {
  drawPercent: string;
  seed: string;
  overwrite: boolean;
  /** Simulated in a real tournament (administrators). */
  real?: boolean;
}): FillRandomRequest | null {
  const draw = Number(form.drawPercent);
  if (form.drawPercent.trim() === "" || !Number.isFinite(draw) || draw < 0 || draw > 100) return null;
  const body: FillRandomRequest = { drawRate: Math.round(draw) / 100 };
  const seedText = form.seed.trim();
  if (seedText !== "") {
    const seed = Number(seedText);
    if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) return null;
    body.seed = seed;
  }
  if (form.overwrite) body.overwrite = true;
  if (form.real) body.realTournament = true;
  return body;
}
