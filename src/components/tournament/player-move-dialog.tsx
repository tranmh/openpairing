// src/components/tournament/player-move-dialog.tsx
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { LateEntryNoticeDialog } from "./late-entry-section";
import { movePlayers } from "./player-move-api";
import { MoveTargetDetails } from "./player-move-details";
import { keptGroupNotices, moveBody, moveTargetNeedsLateEntry, moveTargetStarted, type MoveTarget } from "./player-move-logic";
import { useLateEntry } from "./use-late-entry";
import { WamGroupField } from "./wam-group-field";

export type { MoveTarget } from "./player-move-logic";

interface PlayerMoveDialogProps {
  tournamentId: string;
  /** Every sibling tournament in the same event; `started` ones take late entrants. */
  moveTargets: MoveTarget[];
  /** Ids of the currently selected players to move. */
  playerIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful move so the caller can refresh + clear selection. */
  onMoved: () => void;
}

/**
 * Move the selected players to a sibling tournament of the event — before or
 * after either started (docs/plans/arbiter-flexibility.md, Phase 4). A
 * started target shows what joining it late means (missed rounds or why the
 * players are not paired) before confirming; the server's explained blocks
 * (source / target started: accept; an open game: a way out) open the
 * BlockedActionDialog; a notice in the answer opens its own dialog.
 */
export function PlayerMoveDialog({
  tournamentId,
  moveTargets,
  playerIds,
  open,
  onOpenChange,
  onMoved,
}: PlayerMoveDialogProps) {
  const t = useTranslations("player");
  const [destination, setDestination] = useState<string>("");
  const [pending, setPending] = useState(false);
  const [movedNotice, setMovedNotice] = useState<BlockPayload | null>(null);
  const blocked = useBlockedAction();
  const [group, setGroup] = useState("");
  const started = moveTargetStarted(moveTargets, destination);
  const lateEntry = useLateEntry(
    destination || null,
    "player",
    open && moveTargetNeedsLateEntry(moveTargets, destination),
  );
  const wamGroups = lateEntry.info?.wamGroups ?? [];

  function handleOpenChange(next: boolean) {
    if (!next) {
      setDestination("");
      setGroup("");
    }
    onOpenChange(next);
  }

  const destinationName =
    moveTargets.find((m) => m.id === destination)?.name ?? "";
  const count = playerIds.length;

  function targetLabel(m: MoveTarget) {
    return m.started ? `${m.name} (${m.type}) · ${t("moveStartedTag")}` : `${m.name} (${m.type})`;
  }

  async function handleConfirm() {
    if (!destination || count === 0) return;
    const name = destinationName;
    setPending(true);
    try {
      await blocked.run(
        (acks) =>
          movePlayers(
            tournamentId,
            moveBody({
              destinationTournamentId: destination,
              playerIds,
              missedRounds: started ? lateEntry.body() : [],
              acknowledge: acks,
              group: wamGroups.length > 0 ? group : "",
            }),
          ),
        {
          onSuccess: (result) => {
            toast.success(
              t("moveSuccess", { count: result.count, tournament: name }),
            );
            // A returning player whose schedule pairs them keeps their WAM
            // group: said, not silent (review F8).
            for (const notice of keptGroupNotices(result)) {
              toast.warning(t(notice.key, notice.params), { duration: 15000 });
            }
            setDestination("");
            setGroup("");
            onMoved();
            if (result.notice) {
              // The move dialog stays open behind the notice; OK closes both.
              setMovedNotice(result.notice);
            } else {
              onOpenChange(false);
            }
          },
          onError: (res) => {
            toast.error(res.error || t("moveError"));
          },
        },
      );
    } catch {
      toast.error(t("moveError"));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="player-move-dialog">
        <DialogHeader>
          <DialogTitle>{t("moveTitle")}</DialogTitle>
          <DialogDescription>
            {t("moveDescription", { count })}
          </DialogDescription>
        </DialogHeader>

        {moveTargets.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("moveNoSiblings")}</p>
        ) : (
          <div className="space-y-2">
            <label
              htmlFor="move-destination"
              className="text-sm font-medium"
            >
              {t("moveDestinationLabel")}
            </label>
            <Select
              value={destination}
              onValueChange={(v) => {
                setDestination(v ?? "");
                setGroup("");
              }}
              items={Object.fromEntries(
                moveTargets.map((m) => [m.id, targetLabel(m)]),
              )}
            >
              <SelectTrigger
                id="move-destination"
                className="w-full"
                data-testid="move-destination-trigger"
              >
                <SelectValue placeholder={t("moveDestinationPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {moveTargets.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {targetLabel(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {destination && wamGroups.length > 0 && (
          <WamGroupField id="move-wam-group" groups={wamGroups} value={group} onChange={setGroup} />
        )}

        <MoveTargetDetails
          targetName={destinationName}
          started={started}
          info={lateEntry.info}
          selection={lateEntry.selection}
          onChoose={lateEntry.choose}
        />

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={pending || blocked.working}
          >
            {t("moveCancel")}
          </Button>
          <Button
            disabled={pending || blocked.working || !destination || count === 0}
            onClick={handleConfirm}
            data-testid="move-confirm"
          >
            {t("moveConfirm")}
          </Button>
        </DialogFooter>

        <BlockedActionDialog
          block={blocked.offer?.block ?? null}
          working={blocked.working}
          onAccept={() => void blocked.accept()}
          onCancel={blocked.dismiss}
          onWorkaround={() => undefined}
          actionIds={[]}
        />
        <LateEntryNoticeDialog
          notice={movedNotice}
          onClose={() => {
            setMovedNotice(null);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
