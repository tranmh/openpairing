/**
 * Data builders of the pairing-view tests (players, explained blocks,
 * readiness and preview answers), shared by the no-DOM view-behaviour tests
 * (re-exported by ./fixtures) and the DOM tests (../dom/).
 */
export const player = (id: string, name: string, rating = 2000, startingRank = 1) => ({
  id,
  name,
  ratingNational: rating,
  ratingInternational: 0,
  startingRank,
});

/** An explained block (src/lib/blocks/response.ts). */
export function block(
  code: string,
  opts: {
    overridable?: boolean;
    ack?: string | null;
    workarounds?: { id: string; kind?: "action" | "link"; label?: string; href?: string; params?: Record<string, unknown> }[];
  } = {},
) {
  return {
    code,
    reason: `reason of ${code}`,
    consequence: opts.overridable ? `consequence of ${code}` : null,
    overridable: opts.overridable ?? false,
    ack: opts.ack ?? (opts.overridable ? code : null),
    workarounds: (opts.workarounds ?? []).map((w) => ({ kind: "action", label: `label ${w.id}`, ...w })),
  };
}

/** The 409 body of an explained block. */
export const blockBody = (code: string, opts: Parameters<typeof block>[1] = {}) => ({
  error: `error of ${code}`,
  code,
  block: block(code, opts),
});

/** A readiness answer (GET …/rounds/next/readiness). */
export function readiness(opts: { blocks?: ReturnType<typeof blockBody>[]; manualReady?: boolean } = {}) {
  const blocks = opts.blocks ?? [];
  return {
    ready: blocks.length === 0,
    nextRoundNumber: 1,
    pairingSystem: null,
    pairingSystemLabel: null,
    blocks,
    manual: { ready: opts.manualReady ?? true, blocks: [] },
  };
}

/** A preview answer (POST …/rounds?preview=1) with a plan that can be committed. */
export function previewData(opts: { ready?: boolean; roundNumber?: number } = {}) {
  const ready = opts.ready ?? true;
  return {
    preview: true,
    ready,
    previewHash: ready ? "hash-1" : null,
    previewToken: ready ? "token-1" : null,
    roundNumber: opts.roundNumber ?? 1,
    pairingSystem: null,
    pairingSystemLabel: null,
    manual: false,
    outcome: "rounds",
    blocks: [],
    refusal: null,
    rounds: [],
    scoresBefore: {},
    teamScoresBefore: {},
  };
}

export const T = "/api/tournaments/t1";
export const READINESS = `${T}/rounds/next/readiness`;
