/**
 * The pairing preview on the client (docs/plans/arbiter-flexibility.md,
 * Phase 5): the shape `POST /rounds?preview=1` answers, and the pure
 * decisions of the preview dialog. Unit-tested without a DOM.
 */
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import type { GenerateRoundOptions } from "./sort-warning-actions";
import type { PairingData } from "./pairing-types";

export interface PreviewTeam {
  id: string;
  name: string;
  shortName: string | null;
}

/** A team match of the preview, with its boards (pairings-table shape). */
export interface PreviewTeamPairing {
  id: string;
  homeTeam: PreviewTeam;
  awayTeam: PreviewTeam | null;
  homeScore: number;
  awayScore: number;
  isManual: boolean;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  boardPairings: PairingData[];
}

export interface PreviewRound {
  roundNumber: number;
  wamPhase: string | null;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  pairings: (PairingData & { koBracketSlot: number | null; koMatchNumber: number | null })[];
  teamPairings: PreviewTeamPairing[];
}

export interface PreviewBlock {
  error: string;
  code: string;
  block: BlockPayload;
  /** The request accepts it (its ack was sent). */
  acknowledged: boolean;
}

/** `POST /rounds?preview=1` (src/lib/pairing/round-generation/preview.ts, `RoundPreview`). */
export interface RoundPreviewData {
  preview: true;
  ready: boolean;
  previewHash: string | null;
  previewToken: string | null;
  roundNumber: number | null;
  pairingSystem: string | null;
  pairingSystemLabel: string | null;
  manual: boolean;
  outcome: "rounds" | "completeStage" | "completeTournament" | null;
  blocks: PreviewBlock[];
  refusal: { status: number; error: string | null; code: string | null } | null;
  rounds: PreviewRound[];
  scoresBefore: Record<string, number>;
  teamScoresBefore: Record<string, number>;
}

/** The blocks the arbiter has not accepted (each stops the preview from having a plan). */
export function openBlocks(preview: RoundPreviewData | null): PreviewBlock[] {
  return (preview?.blocks ?? []).filter((b) => !b.acknowledged);
}

/** The accepted blocks: what accepting them will do, shown above the pairings. */
export function acceptedBlocks(preview: RoundPreviewData | null): PreviewBlock[] {
  return (preview?.blocks ?? []).filter((b) => b.acknowledged);
}

/** "Create this round" is offered: there is a plan, with its hash and token. */
export function canCommitPreview(preview: RoundPreviewData | null): boolean {
  return !!preview && preview.ready && !!preview.previewHash && !!preview.previewToken;
}

/** The generate options that commit this preview: the preview's own options, plus hash and token. */
export function commitOptions(
  preview: RoundPreviewData,
  opts: GenerateRoundOptions,
): GenerateRoundOptions {
  return {
    ...opts,
    commit: { previewHash: preview.previewHash!, previewToken: preview.previewToken! },
  };
}

/** Accepting an open block: preview again with its ack added (once). */
export function withAcknowledged(opts: GenerateRoundOptions, ack: string): GenerateRoundOptions {
  const acknowledge = opts.acknowledge ?? [];
  return acknowledge.includes(ack) ? opts : { ...opts, acknowledge: [...acknowledge, ack] };
}

/** The page (one round per page) clamped into range; 0 without rounds. */
export function clampPage(page: number, preview: RoundPreviewData | null): number {
  const count = preview?.rounds.length ?? 0;
  if (count === 0) return 0;
  return Math.min(Math.max(page, 0), count - 1);
}

/** Byes of a round: individual bye rows, or team matches without an away team. */
export function byeCount(round: PreviewRound): number {
  return (
    round.pairings.filter((p) => p.blackPlayer === null).length +
    round.teamPairings.filter((m) => m.awayTeam === null).length
  );
}

/** A round with no game and no match: made by hand, paired in the editor. */
export function isEmptyRound(round: PreviewRound): boolean {
  return round.pairings.length === 0 && round.teamPairings.length === 0;
}
