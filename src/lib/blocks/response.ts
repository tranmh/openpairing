/**
 * The JSON answer of an explained block (docs/plans/arbiter-flexibility.md).
 *
 * Pure: the caller hands in a `translate` function, so this module stays free
 * of `next-intl` / `next/server` (src/lib/CLAUDE.md, "Route logic split").
 * `blocked()` in src/lib/api/route.ts and the round-generation prelude build
 * the HTTP response around `blockBody`.
 */
import {
  BLOCKS,
  WORKAROUNDS,
  effectiveDefinition,
  type BlockCode,
  type WorkaroundId,
} from "./definitions";

/** HTTP status of every block answer. */
export const BLOCK_STATUS = 409;

/** The namespace of every `reasonKey` / `consequenceKey` / workaround label. */
export const BLOCKS_NAMESPACE = "blocks";

export type MessageParams = Record<string, string | number>;

/** The notes a block instance may add to its reason (`blocks.note.<note>`). */
export const BLOCK_NOTES = ["postponedMatch"] as const;
export type BlockNote = (typeof BLOCK_NOTES)[number];

/** A message in one of the existing API namespaces (the legacy `error`). */
export interface LegacyMessage {
  ns: string;
  key: string;
  params?: MessageParams;
}

/** One refusal, as a guard reports it. */
export interface BlockInstance {
  code: BlockCode;
  /**
   * Met by a hand-made round (`POST /rounds?manual=1`): a block that declares
   * a manual consequence is class i then (`effectiveDefinition`).
   */
  manual?: boolean;
  /**
   * `error` as the refusal answered before the block mechanism: a message in
   * the route's API namespace, or a literal text (an engine's own message).
   */
  error: LegacyMessage | { text: string };
  /** Top-level `code` the refusal answered before (`STAGE_…`, `PARTICIPANTS_NOT_SORTED`); defaults to the block code. */
  legacyCode?: string;
  /** ICU arguments of the reason and consequence. */
  params?: MessageParams;
  /** The workarounds this instance offers, a subset of the definition's (default: all of them). */
  workarounds?: readonly WorkaroundId[];
  /** Per-workaround parameters for the client (`roundNumber`, `engine`, …). */
  workaroundParams?: Partial<Record<WorkaroundId, MessageParams>>;
  /**
   * A second sentence of the reason for a particular case of the block
   * (`blocks.note.<note>`, same params), e.g. the postponed match that keeps
   * a team round open (team leagues, Phase 3).
   */
  note?: BlockNote;
  /** Technical detail shown below the translated reason (a raw engine message). */
  detail?: string;
  /** Further top-level fields the refusal carried before (`violations`, `tiedMatches`, …). */
  extra?: Record<string, unknown>;
}

export type Translate = (ns: string, key: string, params?: MessageParams) => string;

export interface WorkaroundPayload {
  id: WorkaroundId;
  kind: "action" | "link";
  label: string;
  href?: string;
  params?: MessageParams;
}

export interface BlockPayload {
  code: BlockCode;
  reason: string;
  consequence: string | null;
  overridable: boolean;
  ack: string | null;
  workarounds: WorkaroundPayload[];
  detail?: string;
}

export interface BlockBody extends Record<string, unknown> {
  error: string;
  code: string;
  block: BlockPayload;
}

/** The `block` member: reason, consequence, ack and the workaround buttons. */
export function blockPayload(
  instance: BlockInstance,
  translate: Translate,
  tournamentId: string,
): BlockPayload {
  const def = BLOCKS[instance.code];
  const effective = effectiveDefinition(instance);
  const params = instance.params ?? {};
  const allowed = new Set<WorkaroundId>(def.workarounds);
  const offered = (instance.workarounds ?? def.workarounds).filter((id) => allowed.has(id));
  const payload: BlockPayload = {
    code: def.code,
    reason: instance.note
      ? `${translate(BLOCKS_NAMESPACE, def.reasonKey, params)} ${translate(BLOCKS_NAMESPACE, `note.${instance.note}`, params)}`
      : translate(BLOCKS_NAMESPACE, def.reasonKey, params),
    consequence: effective.consequenceKey
      ? translate(BLOCKS_NAMESPACE, effective.consequenceKey, params)
      : null,
    overridable: effective.overridable,
    ack: effective.ack,
    workarounds: offered.map((id) => {
      const w = WORKAROUNDS[id];
      const wParams = instance.workaroundParams?.[id];
      return {
        id,
        kind: w.kind,
        label: translate(BLOCKS_NAMESPACE, `workaround.${id}`, wParams ?? {}),
        // A workaround may point at another tournament (`openOriginal`):
        // its params name it as `tournamentId`.
        ...(w.href
          ? {
              href: w.href.replace(
                "{id}",
                typeof wParams?.tournamentId === "string" ? wParams.tournamentId : tournamentId,
              ),
            }
          : {}),
        ...(wParams ? { params: wParams } : {}),
      };
    }),
  };
  if (instance.detail) payload.detail = instance.detail;
  return payload;
}

/** The whole 409 body: legacy `error` / `code` (+ extra fields) and `block`. */
export function blockBody(
  instance: BlockInstance,
  translate: Translate,
  tournamentId: string,
): BlockBody {
  const error =
    "text" in instance.error
      ? instance.error.text
      : translate(instance.error.ns, instance.error.key, instance.error.params ?? {});
  return {
    ...(instance.extra ?? {}),
    error,
    code: instance.legacyCode ?? instance.code,
    block: blockPayload(instance, translate, tournamentId),
  };
}
