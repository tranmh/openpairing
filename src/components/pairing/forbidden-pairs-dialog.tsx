"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  FideModeBreakGlassDialog,
  isFideModeLocked,
} from "@/components/tournament/fide-mode-break-glass-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { X } from "lucide-react";
import { apiFetch } from "@/lib/client/api-fetch";

interface PlayerOption {
  id: string;
  name: string;
  startingRank: number;
}

interface ForbiddenPairRow {
  id: string;
  player1: PlayerOption;
  player2: PlayerOption;
}

interface ForbiddenPairsDialogProps {
  tournamentId: string;
  players: PlayerOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

async function fetchForbiddenPairs(
  tournamentId: string,
): Promise<ForbiddenPairRow[] | null> {
  const res = await apiFetch<ForbiddenPairRow[]>(`/api/tournaments/${tournamentId}/forbidden-pairs`, {
    errorBody: "skip",
  });
  return res.ok ? res.data : null;
}

export function ForbiddenPairsDialog({
  tournamentId,
  players,
  open,
  onOpenChange,
}: ForbiddenPairsDialogProps) {
  const t = useTranslations("forbiddenPairs");

  const [pairs, setPairs] = useState<ForbiddenPairRow[]>([]);
  const [player1Id, setPlayer1Id] = useState("");
  const [player2Id, setPlayer2Id] = useState("");
  const [saving, setSaving] = useState(false);
  // FIDE-mode break-glass: pairs of a save answered 409 + FIDE_MODE_LOCKED,
  // held until the arbiter confirms (re-send with breakGlass) or cancels.
  const [breakGlassPairs, setBreakGlassPairs] = useState<
    { player1Id: string; player2Id: string }[] | null
  >(null);

  // (Re)load whenever the dialog opens; the cancel flag drops a response that
  // arrives after the dialog closed or the tournament changed.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetchForbiddenPairs(tournamentId).then((rows) => {
      if (!cancelled && rows) setPairs(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [open, tournamentId]);

  async function savePairs(
    newPairs: { player1Id: string; player2Id: string }[],
    breakGlass = false,
  ) {
    setSaving(true);
    try {
      // Lenient error body (was `.catch(() => null)`): only `error` and the
      // FIDE-lock code are read, and both are absent from `{}` as from null.
      const res = await apiFetch<ForbiddenPairRow[]>(
        `/api/tournaments/${tournamentId}/forbidden-pairs`,
        {
          method: "PUT",
          body: breakGlass ? { pairs: newPairs, breakGlass: true } : { pairs: newPairs },
        }
      );
      if (res.ok) {
        setPairs(res.data);
        return;
      }
      // FIDE-mode hard lock: adding a forbidden pair requires the explicit
      // break-glass confirmation (irreversibly revokes FIDE mode).
      if (isFideModeLocked(res.body)) {
        setBreakGlassPairs(newPairs);
        return;
      }
      toast.error(res.error || t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  function handleAdd() {
    if (!player1Id || !player2Id || player1Id === player2Id) return;
    const exists = pairs.some(
      (p) =>
        (p.player1.id === player1Id && p.player2.id === player2Id) ||
        (p.player1.id === player2Id && p.player2.id === player1Id)
    );
    if (exists) return;

    const newPairs = [
      ...pairs.map((p) => ({
        player1Id: p.player1.id,
        player2Id: p.player2.id,
      })),
      { player1Id, player2Id },
    ];
    savePairs(newPairs);
    setPlayer1Id("");
    setPlayer2Id("");
  }

  function handleDelete(index: number) {
    const newPairs = pairs
      .filter((_, i) => i !== index)
      .map((p) => ({
        player1Id: p.player1.id,
        player2Id: p.player2.id,
      }));
    savePairs(newPairs);
  }

  if (!open) return null;

  const sortedPlayers = [...players].sort(
    (a, b) => a.startingRank - b.startingRank
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-background rounded-lg shadow-lg w-full max-w-lg p-6 max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{t("title")}</h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <p className="text-sm text-muted-foreground mb-4">
          {t("description")}
        </p>

        <div className="flex-1 overflow-y-auto mb-4">
          {pairs.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              {t("noPairs")}
            </p>
          ) : (
            <div className="space-y-2">
              {pairs.map((pair, i) => (
                <div
                  key={pair.id}
                  className="flex items-center justify-between rounded-md border px-3 py-2"
                >
                  <span className="text-sm">
                    {pair.player1.startingRank}. {pair.player1.name}
                    {" — "}
                    {pair.player2.startingRank}. {pair.player2.name}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(i)}
                    disabled={saving}
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t pt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("playerA")}</Label>
              <Select value={player1Id} onValueChange={(v) => setPlayer1Id(v ?? "")} items={Object.fromEntries(sortedPlayers.map((p) => [p.id, `${p.startingRank}. ${p.name}`]))}>
                <SelectTrigger aria-label={t("playerA")}>
                  <SelectValue placeholder={t("selectPlayer")} />
                </SelectTrigger>
                <SelectContent>
                  {sortedPlayers.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.startingRank}. {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("playerB")}</Label>
              <Select value={player2Id} onValueChange={(v) => setPlayer2Id(v ?? "")} items={Object.fromEntries(sortedPlayers.filter((p) => p.id !== player1Id).map((p) => [p.id, `${p.startingRank}. ${p.name}`]))}>
                <SelectTrigger aria-label={t("playerB")}>
                  <SelectValue placeholder={t("selectPlayer")} />
                </SelectTrigger>
                <SelectContent>
                  {sortedPlayers
                    .filter((p) => p.id !== player1Id)
                    .map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.startingRank}. {p.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button
            onClick={handleAdd}
            disabled={!player1Id || !player2Id || player1Id === player2Id || saving}
            size="sm"
            className="w-full"
          >
            {t("addPair")}
          </Button>
        </div>
      </div>
      <FideModeBreakGlassDialog
        open={breakGlassPairs !== null}
        onOpenChange={(dialogOpen) => {
          if (!dialogOpen) setBreakGlassPairs(null);
        }}
        onConfirm={() => {
          const pending = breakGlassPairs;
          setBreakGlassPairs(null);
          if (pending) void savePairs(pending, true);
        }}
      />
    </div>
  );
}
