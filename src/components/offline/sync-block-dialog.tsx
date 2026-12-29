"use client";

import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import type { BlockPayload, WorkaroundPayload } from "@/components/blocks/blocks-logic";
import { syncWorkaroundIds, type SyncWorkaroundHandlers } from "./sync-logic";

/**
 * A refused sync action with a way out (finding 73): the app's one
 * `BlockedActionDialog`, its buttons the handlers the view can perform
 * (upload as a new tournament, open the server's download page, try again,
 * fetch the server's status). Nothing to accept (class ii).
 */
export function SyncBlockDialog({
  block,
  onClose,
  handlers,
}: {
  block: BlockPayload | null;
  onClose: () => void;
  handlers: SyncWorkaroundHandlers;
}) {
  return (
    <BlockedActionDialog
      block={block}
      working={false}
      onAccept={onClose}
      onCancel={onClose}
      actionIds={syncWorkaroundIds(handlers)}
      onWorkaround={(w: WorkaroundPayload) => {
        onClose();
        handlers[w.id as keyof SyncWorkaroundHandlers]?.();
      }}
    />
  );
}
