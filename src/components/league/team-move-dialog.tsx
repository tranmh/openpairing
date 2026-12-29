"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { moveTeam } from "./league-api";

export interface TeamMoveTarget {
  id: string;
  name: string;
}

/**
 * Move a team to another division of the league season (league WTO port,
 * phase 6): before either division has a round. The team takes its members,
 * club, number and officials along. A refusal (a round meanwhile, a division
 * outside the season) is an explained block (class ii, no override).
 */
export function TeamMoveDialog({
  tournamentId,
  team,
  targets,
  onClose,
  onMoved,
}: {
  tournamentId: string;
  team: { id: string; name: string } | null;
  targets: readonly TeamMoveTarget[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const t = useTranslations("league");
  const tc = useTranslations("common");
  const ids = useId();
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const blocked = useBlockedAction();

  async function submit() {
    if (!team || !target) return;
    setBusy(true);
    try {
      await blocked.run(() => moveTeam(tournamentId, team.id, target), {
        onSuccess: () => {
          toast.success(t("teamMove.moved", { team: team.name }));
          setTarget("");
          onMoved();
          onClose();
        },
        onError: (r) => toast.error(r.error || t("teamMove.failed")),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={team !== null}
      onOpenChange={(open) => {
        if (!open) {
          setTarget("");
          onClose();
        }
      }}
    >
      <DialogContent data-testid="team-move-dialog">
        <DialogHeader>
          <DialogTitle>{t("teamMove.title", { team: team?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("teamMove.description")}</DialogDescription>
        </DialogHeader>
        <label className="block text-sm" htmlFor={`${ids}-target`}>
          {t("teamMove.target")}
          <select
            id={`${ids}-target`}
            className="bg-input"
            value={target}
            disabled={busy}
            onChange={(e) => setTarget(e.target.value)}
            data-testid="team-move-target"
          >
            <option value="">{t("teamMove.choose")}</option>
            {targets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <BlockedActionDialog
          block={blocked.offer?.block ?? null}
          working={blocked.working}
          onAccept={() => void blocked.accept()}
          onCancel={blocked.dismiss}
          onWorkaround={blocked.dismiss}
          actionIds={[]}
        />
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="button" disabled={busy || !target} onClick={() => void submit()} data-testid="team-move-submit">
            {t("teamMove.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
