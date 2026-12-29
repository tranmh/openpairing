"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { apiFetch } from "@/lib/client/api-fetch";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf } from "@/components/blocks/blocks-logic";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";

interface PlayerInfo {
  id: string;
  name: string;
}

interface ExclusionDialogProps {
  tournamentId: string;
  roundNumber: number;
  pairedPlayerIds: Set<string>;
}

export function ExclusionDialog({
  tournamentId,
  roundNumber,
  pairedPlayerIds,
}: ExclusionDialogProps) {
  const t = useTranslations("exclusion");
  const tc = useTranslations("common");

  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<PlayerInfo[]>([]);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  // Players' own bye requests still awaiting the arbiter: shown ticked; a
  // save approves the ticked ones and rejects the ones the arbiter unticked.
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  // EXCLUSIONS_NOT_SWISS / EXCLUSIONS_ROUND_STARTED: why the exclusions
  // would have no effect (docs/plans/arbiter-flexibility.md, Phase 4).
  const blocked = useBlockedAction();

  useEffect(() => {
    if (!open) return;

    async function load() {
      setLoading(true);
      try {
        const [playersRes, exclusionsRes] = await Promise.all([
          apiFetch<{ id: string; name: string; active: boolean }[]>(
            `/api/tournaments/${tournamentId}/players`,
            { errorBody: "skip" },
          ),
          apiFetch<{ playerIds: string[]; pendingPlayerIds?: string[] }>(
            `/api/tournaments/${tournamentId}/rounds/${roundNumber}/exclusions`,
            { errorBody: "skip" },
          ),
        ]);

        if (playersRes.ok) {
          const allPlayers = playersRes.data;
          setPlayers(
            allPlayers
              .filter((p: { active: boolean }) => p.active)
              .map((p: { id: string; name: string }) => ({
                id: p.id,
                name: p.name,
              }))
          );
        }

        if (exclusionsRes.ok) {
          const data = exclusionsRes.data;
          const pending = data.pendingPlayerIds ?? [];
          setPendingIds(pending);
          setExcludedIds(new Set([...data.playerIds, ...pending]));
        }
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [open, tournamentId, roundNumber]);

  function toggleExclusion(playerId: string) {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) {
        next.delete(playerId);
      } else {
        next.add(playerId);
      }
      return next;
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      const res = await apiFetch<undefined, BlockErrorBody>(
        `/api/tournaments/${tournamentId}/rounds/${roundNumber}/exclusions`,
        {
          method: "PUT",
          body: { playerIds: Array.from(excludedIds), pendingPlayerIds: pendingIds },
          parse: "none",
          errorBody: "strict",
        }
      );
      if (!res.ok) {
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) {
          // Shown above this dialog, which stays open (nothing was saved).
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(res.error || tc("actionFailed"));
        return;
      }
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
    <BlockedActionDialog
      block={blocked.offer?.block ?? null}
      working={blocked.working}
      onAccept={() => void blocked.accept()}
      onCancel={blocked.dismiss}
      onWorkaround={blocked.dismiss}
      actionIds={[]}
    />
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        {t("manageExclusions")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("title", { round: roundNumber })}</DialogTitle>
          <DialogDescription>
            {t("description")}
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <p className="py-4 text-sm text-muted-foreground">{tc("loading")}</p>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-1">
            {players.map((player) => {
              const isExcluded = excludedIds.has(player.id);
              const isPaired = pairedPlayerIds.has(player.id);
              return (
                <label
                  key={player.id}
                  className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted cursor-pointer"
                >
                  <Checkbox
                    checked={isExcluded}
                    onCheckedChange={() => toggleExclusion(player.id)}
                  />
                  <span>{player.name}</span>
                  {isExcluded && isPaired && (
                    <span className="text-xs text-orange-600 ml-auto">
                      {t("inPairings")}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button onClick={handleSave} disabled={saving || loading}>
            {saving ? tc("saving") : tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
