/**
 * The offline app's coded refusals that have a way out, as explained blocks
 * (docs/plans/offline-single-binary.md, finding 73): the code of the
 * refusal → its block in the shared registry (`@/lib/blocks/definitions`),
 * so the client shows them with `BlockedActionDialog`, the way out as its
 * button, like every other block of the app. Pure; the answers are built by
 * `syncBlockResponse` (./sync-block-response.ts).
 *
 * The answer keeps the refusal's own `code` (`legacyCode`) and its text as
 * `error`, so a caller that reads `{ error, code }` is unchanged.
 */
import type { BlockCode } from "@/lib/blocks/definitions";
import type { BlockInstance, MessageParams } from "@/lib/blocks/response";
import type { LocalRuleCode } from "./local-sync-rules";

/** A sync action's failure code → its block (the others stay a plain refusal: a toast and the row's status line). */
export const SYNC_FAILURE_BLOCKS: Readonly<Record<string, BlockCode>> = {
  CHECKOUT_RELEASED: "SYNC_CHECKOUT_RELEASED",
  OFFLINE_APP_OUTDATED: "SYNC_APP_OUTDATED",
  UNIT_BUSY: "SYNC_UNIT_BUSY",
  SYNC_REVISION_MISMATCH: "SYNC_REVISION_MISMATCH",
};

/** The binary's local rules (A.7) → their blocks (way out: Offline & Sync — check in, download again, unlink). */
export const LOCAL_RULE_BLOCKS: Readonly<Record<LocalRuleCode, BlockCode>> = {
  DELETE_LINKED: "OFFLINE_DELETE_LINKED",
  RESTORE_LINKED: "OFFLINE_RESTORE_LINKED",
  MOVE_OTHER_UNIT: "OFFLINE_MOVE_OTHER_UNIT",
  EVENT_LINKED: "OFFLINE_EVENT_LINKED",
  ATTACH_LINKED: "OFFLINE_ATTACH_LINKED",
};

/** The block instance of a refusal, or null when its code has no block. */
export function syncBlockInstance(code: string, text: string, params: MessageParams = {}, extra?: Record<string, unknown>): BlockInstance | null {
  const block = SYNC_FAILURE_BLOCKS[code] ?? (LOCAL_RULE_BLOCKS as Record<string, BlockCode>)[code];
  if (!block) return null;
  return { code: block, legacyCode: code, error: { text }, params, ...(extra ? { extra } : {}) };
}
