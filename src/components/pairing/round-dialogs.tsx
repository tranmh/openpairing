"use client";

import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { ReadinessPanel } from "@/components/blocks/readiness-panel";
import type { Readiness, WorkaroundPayload } from "@/components/blocks/blocks-logic";
import type { BlockedAction } from "@/components/blocks/use-blocked-action";
import { RoundPreviewDialog } from "./round-preview-dialog";
import type { RoundPreviewState } from "./use-round-preview";

/**
 * The explained-block surfaces every pairing view mounts in front of its
 * rounds (docs/plans/arbiter-flexibility.md): the BlockedActionDialog, the
 * pairing preview (Phase 5) and the why-blocked panel (Phase 1), in that
 * order. A way out taken in any of them closes the dialog first, then runs
 * the view's action (`workarounds`, from `workaroundDispatcher`). Renders no
 * markup of its own.
 */
export function RoundDialogs({
  blocked,
  workarounds,
  preview,
  sortingDisplay,
  playerGroups,
  readiness,
  showReadiness,
  readOnly,
}: {
  blocked: Pick<BlockedAction, "offer" | "working" | "accept" | "dismiss">;
  /** The actions the view can perform and its dispatch by id. */
  workarounds: { actionIds: readonly string[]; onWorkaround: (w: WorkaroundPayload) => void };
  /** The pairing preview; null: not mounted (the knockout team's embedded team view). */
  preview: RoundPreviewState | null;
  sortingDisplay: string;
  /** WAM: playerId → group, for the preview's group headers. */
  playerGroups?: Record<string, string>;
  readiness: Readiness | null;
  /** The why-blocked panel is shown (not on a stage tab that never generates). */
  showReadiness: boolean;
  readOnly: boolean;
}) {
  function handleWorkaround(w: WorkaroundPayload) {
    blocked.dismiss();
    workarounds.onWorkaround(w);
  }

  return (
    <>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={handleWorkaround}
        actionIds={workarounds.actionIds}
      />
      {preview && (
        <RoundPreviewDialog
          state={preview}
          sortingDisplay={sortingDisplay}
          playerGroups={playerGroups}
          onWorkaround={handleWorkaround}
          actionIds={workarounds.actionIds}
        />
      )}
      {showReadiness && (
        <ReadinessPanel
          readiness={readiness}
          readOnly={readOnly}
          onWorkaround={handleWorkaround}
          actionIds={workarounds.actionIds}
        />
      )}
    </>
  );
}
