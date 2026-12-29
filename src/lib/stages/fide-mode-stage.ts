/**
 * A stage that pairs another system than Swiss, added to a tournament whose
 * FIDE mode is ACTIVE (review F7(c) of decision 11, 2026-12-13). FIDE mode
 * allows the Swiss system only (src/lib/tournament-settings/fide-mode-rules.ts)
 * and cannot be switched off, only revoked: POST /stages and POST
 * /stages/from-preset answer the explained 409 STAGE_FIDE_MODE, whose
 * acceptance is the FIDE break-glass (ack FIDE_MODE_LOCKED: `breakGlass:
 * true`, `acknowledge`, `?ack=`); accepted, the route revokes FIDE mode in the
 * transaction that writes the stage (`revokeFideMode`, action STAGE_SYSTEM).
 *
 * The other ways a non-Swiss stage appears are covered elsewhere: the stage
 * PATCH cannot change a stage's system (stageSystemImmutable), and the type
 * conversion that leaves Swiss (an appended knockout stage included) asks
 * CONVERT_FIDE_MODE (src/lib/tournament-conversion.ts). The close that would
 * insert a KNOCKOUT / ROUND_ROBIN playoff stage (`tieAtCut: "PLAYOFF"`, POST
 * /stages/[stageId]/close) asks STAGE_FIDE_MODE too, and FIDE mode cannot be
 * switched on over a non-Swiss stage (`fideModeNonSwissStage`,
 * src/lib/tournament-settings/fide-mode-rules.ts) — final review, finding 4.
 * A tournament already in that state keeps working (decision 11).
 */
import type { BlockInstance } from "@/lib/blocks/response";
import { acknowledgedBlocks, ackSearchParams, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { isSystem } from "@/lib/tournament-types";

/** STAGE_FIDE_MODE when FIDE mode is ACTIVE and one of `systems` is not Swiss, else null. */
export function stageFideModeBlock(
  fideMode: string | null | undefined,
  systems: readonly string[],
): BlockInstance | null {
  if (fideMode !== "ACTIVE") return null;
  if (systems.every((s) => isSystem(s, "SWISS"))) return null;
  return { code: "STAGE_FIDE_MODE", error: { ns: "stagesApi", key: "stageFideMode" } };
}

/**
 * The acknowledgements of a stage request (body `breakGlass` / `acknowledge`,
 * query `?ack=`) and its body without those two fields — the stage schemas
 * are strict.
 */
export function splitStageRequestAcks(
  request: { url?: unknown },
  raw: unknown,
): { body: unknown; acks: Set<string> } {
  const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body: raw });
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { body: raw, acks };
  const { breakGlass: _breakGlass, acknowledge: _acknowledge, ...body } = raw as Record<string, unknown>;
  return { body, acks };
}

/**
 * The FIDE decision of a stage write: `{ open }` — the block to answer —, or
 * `{ revoke }` — true when the accepted break-glass revokes FIDE mode.
 */
export function decideStageFideMode(
  fideMode: string | null | undefined,
  systems: readonly string[],
  acks: ReadonlySet<string>,
): { open: BlockInstance } | { revoke: boolean } {
  const block = stageFideModeBlock(fideMode, systems);
  if (!block) return { revoke: false };
  const open = pickBlockToAnswer([block], acks);
  if (open) return { open };
  return { revoke: acknowledgedBlocks([block], acks).length > 0 };
}
