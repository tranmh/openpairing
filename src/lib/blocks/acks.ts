/**
 * Acknowledgements of overridable blocks (docs/plans/arbiter-flexibility.md).
 *
 * A request acknowledges a block by naming its `ack` code, in the JSON body
 * (`acknowledge: ["ROUNDS_LIMIT_REACHED"]`) or in the query string
 * (`?ack=ROUNDS_LIMIT_REACHED`, repeatable or comma-separated). Two older
 * spellings stay valid as aliases:
 *
 * - `?force=1` (pre-R1 sort check "continue anyway") ⇒ `PARTICIPANTS_NOT_SORTED`
 * - `breakGlass: true` in the body (FIDE mode hard lock) ⇒ `FIDE_MODE_LOCKED`
 *
 * Codes that name no overridable block are dropped: an acknowledgement can
 * only ever lift the block it names, never an unknown or class-ii one.
 */
import { BLOCKS, effectiveDefinition, type BlockCode } from "./definitions";

/** The FIDE-mode break-glass, spelled as an acknowledgement (see fide-mode.ts). */
export const FIDE_MODE_ACK = "FIDE_MODE_LOCKED";

const ACK_CODES: ReadonlySet<string> = new Set([
  ...Object.values(BLOCKS)
    .map((b) => b.ack)
    .filter((ack): ack is string => ack !== null),
  // Blocks a hand-made round may accept (their ack is the code itself).
  ...Object.values(BLOCKS)
    .filter((b) => b.manualConsequenceKey !== null)
    .map((b) => b.code),
  FIDE_MODE_ACK,
]);

/**
 * The query of a request for `?ack=` / `?force=1`; null when the request
 * carries no parsable URL (route tests that build a bare `{ json }` request).
 */
export function ackSearchParams(request: { url?: unknown }): URLSearchParams | null {
  if (typeof request.url !== "string") return null;
  try {
    return new URL(request.url).searchParams;
  } catch {
    return null;
  }
}

export function parseAcknowledgements(source: {
  searchParams?: URLSearchParams | null;
  body?: unknown;
}): Set<string> {
  const raw: string[] = [];
  const params = source.searchParams;
  if (params) {
    for (const value of params.getAll("ack")) raw.push(...value.split(","));
    if (params.get("force") === "1") raw.push("PARTICIPANTS_NOT_SORTED");
  }
  const body = source.body;
  if (body !== null && typeof body === "object" && !Array.isArray(body)) {
    const acknowledge = (body as { acknowledge?: unknown }).acknowledge;
    if (Array.isArray(acknowledge)) {
      for (const code of acknowledge) if (typeof code === "string") raw.push(code);
    }
    if ((body as { breakGlass?: unknown }).breakGlass === true) raw.push(FIDE_MODE_ACK);
  }
  return new Set(raw.map((code) => code.trim()).filter((code) => ACK_CODES.has(code)));
}

/** A block as the ack helpers see it: its code, and whether a hand-made round met it. */
export type AckableBlock = { code: BlockCode; manual?: boolean };

/**
 * True when the block is overridable (for this instance: a hand-made round may
 * lift a class-ii block, see `effectiveDefinition`) and `acks` names its ack.
 */
export function isAcknowledged(block: BlockCode | AckableBlock, acks: ReadonlySet<string>): boolean {
  const effective = effectiveDefinition(typeof block === "string" ? { code: block } : block);
  return effective.overridable && effective.ack !== null && acks.has(effective.ack);
}

/**
 * The block a refused request answers, or `null` when every block present is
 * acknowledged (the request proceeds and the caller applies the overrides).
 *
 * A class-ii block always wins over an unacknowledged class-i block, so an
 * arbiter is never asked to accept a consequence while something they cannot
 * accept would still refuse the request afterwards. Among equals, the first
 * in `blocks` (the guard order) answers.
 */
export function pickBlockToAnswer<B extends AckableBlock>(
  blocks: readonly B[],
  acks: ReadonlySet<string>,
): B | null {
  const open = blocks.filter((b) => !isAcknowledged(b, acks));
  if (open.length === 0) return null;
  return open.find((b) => !effectiveDefinition(b).overridable) ?? open[0];
}

/** The acknowledged class-i blocks among `blocks`: the overrides to apply. */
export function acknowledgedBlocks<B extends AckableBlock>(
  blocks: readonly B[],
  acks: ReadonlySet<string>,
): B[] {
  return blocks.filter((b) => isAcknowledged(b, acks));
}
