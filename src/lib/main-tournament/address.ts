/** The public address of a stage: "<slug of the main tournament>~<number>", its first stage 1. Pure. */

/** Never part of a slug somebody types (validations/slug.ts). */
export const STAGE_MARK = "~";

export const stageSlug = (mainSlug: string, number: number) => `${mainSlug}${STAGE_MARK}${number}`;

/** "open~1" → "open": the first stage by its own address; null for any other. */
export function firstStageOf(slugOrId: string): string | null {
  return slugOrId.endsWith(`${STAGE_MARK}1`) ? slugOrId.slice(0, -2) : null;
}

/** The `OR` of a lookup by public address or id: also the first stage's address and the one a stage had before. */
export function addressWhere(slugOrId: string) {
  const first = firstStageOf(slugOrId);
  return {
    OR: [
      { publicSlug: slugOrId },
      { id: slugOrId },
      ...(first ? [{ publicSlug: first }, { id: first }] : [{ followUpOf: { is: { formerSlug: slugOrId } } }]),
    ],
  };
}
