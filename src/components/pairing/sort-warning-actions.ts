import { sortAndContinue } from "./sort-and-continue";
import type { SortWarningState } from "./sort-warning-dialog";

/** What a generate request may carry beyond the plain POST. */
export interface GenerateRoundOptions {
  force?: boolean;
  unratedLottery?: boolean;
  /** Explained blocks the arbiter accepted (docs/plans/arbiter-flexibility.md). */
  acknowledge?: string[];
  /** One-shot pairing engine for this round (the "try the other engine" workaround). */
  engine?: string;
  /**
   * Commit a previewed round (docs/plans/arbiter-flexibility.md, Phase 5):
   * the preview's hash and token go in the body, the server persists exactly
   * that plan or answers the PREVIEW_STALE block.
   */
  commit?: { previewHash: string; previewToken: string };
}

/**
 * POST target for generating the next round (`?force=1`, `?unratedLottery=1`,
 * `?ack=` acknowledged explained blocks, `?engine=` a one-shot pairing engine).
 */
export function roundsUrl(
  tournamentId: string,
  opts: GenerateRoundOptions = {},
): string {
  const params = new URLSearchParams();
  if (opts.force) params.set("force", "1");
  if (opts.unratedLottery) params.set("unratedLottery", "1");
  if (opts.acknowledge && opts.acknowledge.length > 0) params.set("ack", opts.acknowledge.join(","));
  if (opts.engine) params.set("engine", opts.engine);
  const query = params.toString();
  return `/api/tournaments/${tournamentId}/rounds${query ? `?${query}` : ""}`;
}

/**
 * The two actions of the pre-R1 sort dialog, as all three pairing views wire
 * them (one place, so they cannot drift):
 *
 * - "Sort now and continue": sort what was flagged (persisting a changed
 *   criterion), close the dialog, generate WITHOUT force — anything still
 *   unsorted comes back as a fresh 409 and re-opens the dialog.
 * - "Continue anyway": close the dialog, generate WITH force (the server
 *   records the override, or refuses it under FIDE mode).
 *
 * `generate` is the view's own generate handler; it must POST
 * `roundsUrl(tournamentId, opts)`.
 */
export function createSortWarningActions(args: {
  tournamentId: string;
  isTeam: boolean;
  warning: SortWarningState;
  fetch: typeof fetch;
  setWarning: (w: SortWarningState | null) => void;
  generate: (opts?: { force?: boolean }) => Promise<void>;
  onSortError: (message?: string) => void;
}) {
  const { tournamentId, isTeam, warning, setWarning, generate, onSortError } = args;
  return {
    async sortNowAndContinue(): Promise<void> {
      await sortAndContinue({
        tournamentId,
        isTeam,
        warning,
        fetch: args.fetch,
        generate: async () => {
          setWarning(null);
          await generate();
        },
        onSortError,
      });
    },
    async continueAnyway(): Promise<void> {
      setWarning(null);
      await generate({ force: true });
    },
  };
}
