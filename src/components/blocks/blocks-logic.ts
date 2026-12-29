/**
 * Pure client decisions around explained blocks (docs/plans/arbiter-flexibility.md):
 * reading the `block` of a 409, accumulating acknowledgements across
 * consecutive blocks, and what the readiness answer allows the generate
 * button to do. No DOM, no requests.
 */
import type { BlockPayload, WorkaroundPayload } from "@/lib/blocks/response";

export type { BlockPayload, WorkaroundPayload };

/** One entry of the readiness answer: the POST's 409 body for that block. */
export interface ReadinessBlock {
  error: string;
  code: string;
  block: BlockPayload;
}

/** GET /api/tournaments/[id]/rounds/next/readiness. */
export interface Readiness {
  ready: boolean;
  nextRoundNumber: number | null;
  pairingSystem: string | null;
  pairingSystemLabel: string | null;
  blocks: ReadinessBlock[];
  /**
   * What a round made by hand (`POST /rounds?manual=1`) would meet: `ready`
   * when every one of its blocks can be accepted in the dialog. Absent from
   * servers before Phase 2.
   */
  manual?: { ready: boolean; blocks: ReadinessBlock[] };
  /**
   * Notices that do not stop the round (teams short of boards, teams without
   * an active player). Absent from older servers.
   */
  notices?: ReadinessBlock[];
}

/** The `block` of an error body, or null when the answer is not an explained block. */
export function blockOf(body: unknown): BlockPayload | null {
  if (!body || typeof body !== "object") return null;
  const block = (body as { block?: unknown }).block;
  if (!block || typeof block !== "object") return null;
  const b = block as Partial<BlockPayload>;
  if (typeof b.code !== "string" || typeof b.reason !== "string" || !Array.isArray(b.workarounds)) {
    return null;
  }
  return block as BlockPayload;
}

/** The acknowledgements to resend with after accepting `block` (deduplicated, order kept). */
export function withAck(sent: readonly string[], block: BlockPayload): string[] {
  if (!block.overridable || !block.ack) return [...sent];
  return sent.includes(block.ack) ? [...sent] : [...sent, block.ack];
}

/**
 * May the generate button be pressed although the client's own round count
 * says no? Only when every block the server reports can be accepted in the
 * dialog — a class-ii block keeps it disabled and the panel shows the way out.
 */
export function readinessAllowsAttempt(readiness: Readiness | null): boolean {
  return readiness !== null && readiness.blocks.every((b) => b.block.overridable);
}

/**
 * May the arbiter start a round made by hand now? When the readiness answer
 * says so (every block it meets can be accepted); before it has loaded, the
 * view's own `fallback` decides.
 */
export function manualRoundAllowed(readiness: Readiness | null, fallback: boolean): boolean {
  if (!readiness?.manual) return fallback;
  return readiness.manual.ready;
}

/**
 * The workarounds a view shows for a block: every link, and the actions the
 * view can perform (`actionIds`). An action the view cannot perform is not
 * offered as a dead button.
 */
export function visibleWorkarounds(
  block: Pick<BlockPayload, "workarounds">,
  actionIds: readonly string[],
): WorkaroundPayload[] {
  return block.workarounds.filter((w) => (w.kind === "link" ? Boolean(w.href) : actionIds.includes(w.id)));
}

/**
 * A view's workaround actions: `actionIds` (what the dialog and the panel may
 * offer as buttons) and `onWorkaround` (dispatch by id; an id without a
 * handler is ignored — it is never offered).
 */
export function workaroundDispatcher(
  handlers: Partial<Record<WorkaroundPayload["id"], (w: WorkaroundPayload) => void>>,
): { actionIds: string[]; onWorkaround: (w: WorkaroundPayload) => void } {
  return {
    actionIds: Object.keys(handlers),
    onWorkaround: (w) => handlers[w.id]?.(w),
  };
}

/** A numeric workaround parameter (`roundNumber`), or null. */
export function workaroundNumber(w: Pick<WorkaroundPayload, "params">, key: string): number | null {
  const v = w.params?.[key];
  return typeof v === "number" ? v : null;
}

/** A string workaround parameter (`engine`), or null. */
export function workaroundString(w: Pick<WorkaroundPayload, "params">, key: string): string | null {
  const v = w.params?.[key];
  return typeof v === "string" ? v : null;
}
