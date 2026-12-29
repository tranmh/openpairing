"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Dices, Pencil } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/client/api-fetch";

interface PositionOverrideDialogProps {
  tournamentId: string;
  roundNumber: number;
  /** GAME mode: scope the override to one game. */
  pairingId?: string;
  boardPairingId?: string;
  currentSp: number | null;
  /** GAME mode round scope: the redraw action redraws every game. */
  redrawAll?: boolean;
  /** Called after a successful change, for views holding client-side round caches. */
  onUpdated?: () => void;
}

/**
 * Arbiter override for a Chess960 starting position: enter an SP number
 * (0–959) or a FEN, or redraw randomly. Calls the audited
 * starting-position endpoint and refreshes the page on success.
 */
export function PositionOverrideDialog({
  tournamentId,
  roundNumber,
  pairingId,
  boardPairingId,
  currentSp,
  redrawAll = false,
  onUpdated,
}: PositionOverrideDialogProps) {
  const t = useTranslations("chess960");
  const tc = useTranslations("common");
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [spInput, setSpInput] = useState("");
  const [fenInput, setFenInput] = useState("");
  const [saving, setSaving] = useState(false);

  const scope = pairingId !== undefined || boardPairingId !== undefined
    ? { pairingId, boardPairingId }
    : {};

  async function submit(body: Record<string, unknown>) {
    setSaving(true);
    try {
      const res = await apiFetch<{ sp?: unknown }>(
        `/api/tournaments/${tournamentId}/rounds/${roundNumber}/starting-position`,
        {
          method: "PUT",
          body: { ...scope, ...body },
          errorBody: "strict",
        },
      );
      if (!res.ok) {
        toast.error(res.error || t("overrideFailed"));
        return;
      }
      const data = res.data;
      toast.success(
        typeof data.sp === "number"
          ? t("positionSet", { sp: data.sp })
          : t("positionsRedrawn"),
      );
      setOpen(false);
      setSpInput("");
      setFenInput("");
      router.refresh();
      onUpdated?.();
    } catch {
      toast.error(t("overrideFailed"));
    } finally {
      setSaving(false);
    }
  }

  function handleSave() {
    const trimmedFen = fenInput.trim();
    const trimmedSp = spInput.trim();
    if (trimmedSp !== "" && trimmedFen !== "") {
      toast.error(t("spOrFenNotBoth"));
      return;
    }
    if (trimmedSp !== "") {
      const sp = Number(trimmedSp);
      if (!Number.isInteger(sp) || sp < 0 || sp > 959) {
        toast.error(t("invalidSp"));
        return;
      }
      void submit({ sp });
    } else if (trimmedFen !== "") {
      void submit({ fen: trimmedFen });
    } else {
      toast.error(t("spOrFenRequired"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {pairingId !== undefined || boardPairingId !== undefined ? (
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-5 w-5 print:hidden"
              aria-label={t("overrideButton")}
              title={t("overrideButton")}
              data-testid="chess960-override-trigger"
            />
          }
        >
          <Pencil className="h-3 w-3" aria-hidden="true" />
        </DialogTrigger>
      ) : (
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="print:hidden"
              data-testid="chess960-override-trigger"
            />
          }
        >
          <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {t("overrideButton")}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("overrideTitle")}</DialogTitle>
          <DialogDescription>
            {currentSp !== null
              ? t("overrideDescriptionCurrent", { sp: currentSp })
              : t("overrideDescription")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="chess960-sp-input">{t("spInputLabel")}</Label>
            <Input
              id="chess960-sp-input"
              inputMode="numeric"
              placeholder="0–959"
              value={spInput}
              onChange={(e) => setSpInput(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="chess960-fen-input">{t("fenInputLabel")}</Label>
            <Input
              id="chess960-fen-input"
              className="font-mono"
              placeholder="rnbqkbnr/pppppppp/…"
              value={fenInput}
              onChange={(e) => setFenInput(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("fenInputHelp")}</p>
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={() => void submit({ redraw: true })}
            data-testid="chess960-redraw"
          >
            <Dices className="mr-1 h-4 w-4" aria-hidden="true" />
            {redrawAll ? t("redrawAll") : t("redraw")}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button type="button" disabled={saving} onClick={handleSave}>
              {tc("save")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
