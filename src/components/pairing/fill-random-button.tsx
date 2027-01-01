"use client";

/**
 * "Fill with random results" (docs/plans/arbiter-flexibility.md, Phase 6):
 * the simulation button of a TEST COPY — for administrators of any tournament,
 * with a warning (`SimulationScope`) —, in all three pairing views. Opens a
 * small dialog (draw rate, optional seed, replace entered results) and sends
 * `POST …/rounds/[n]/fill-random`; the server refuses every real tournament
 * (FILL_RANDOM_NOT_TEST_COPY), so the button is only rendered on test copies.
 * A refusal opens the explained-block dialog like every other block.
 */
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Dices } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf } from "@/components/blocks/blocks-logic";
import { fillRoundRandom, type FillRandomAnswer } from "./fill-random-api";
import { DEFAULT_DRAW_PERCENT, fillRandomRequest } from "./fill-random-logic";

const RealTournament = createContext(false);

/** Around the pairing views: `real` = simulated results would count in a real tournament. */
export function SimulationScope({ real, children }: { real: boolean; children: ReactNode }) {
  return <RealTournament.Provider value={real}>{children}</RealTournament.Provider>;
}

interface FillRandomButtonProps {
  tournamentId: string;
  roundNumber: number;
  /** Rounds played at the same time, filled with it (the match for third place with the final). */
  alongside?: readonly number[];
  /** Called after the round was filled (the view reloads the round and its status). */
  onFilled: (answer: FillRandomAnswer) => void;
}

export function FillRandomButton({ tournamentId, roundNumber, alongside = [], onFilled }: FillRandomButtonProps) {
  const t = useTranslations("testCopy");
  const tc = useTranslations("common");
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [drawPercent, setDrawPercent] = useState(String(DEFAULT_DRAW_PERCENT));
  const [seed, setSeed] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [working, setWorking] = useState(false);
  const blocked = useBlockedAction();
  const real = useContext(RealTournament);
  const body = fillRandomRequest({ drawPercent, seed, overwrite, real });

  async function handleFill() {
    if (!body) return;
    setWorking(true);
    try {
      const res = await fillRoundRandom(tournamentId, roundNumber, body);
      if (!res.ok) {
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) {
          setOpen(false);
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(res.error || t("fill.failed"));
        return;
      }
      for (const other of alongside) {
        const more = await fillRoundRandom(tournamentId, other, body);
        if (!more.ok) toast.error(more.error || t("fill.failed"));
      }
      setOpen(false);
      toast.success(t("fill.done", { roundNumber, filled: res.data.filled, seed: res.data.seed }));
      onFilled(res.data);
    } catch {
      toast.error(t("fill.failed"));
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="bg-btn ghost sm"
        onClick={() => setOpen(true)}
        data-testid="fill-random-round"
      >
        <Dices aria-hidden="true" size={14} style={{ marginRight: 4, verticalAlign: "-2px" }} />
        {t("fill.button")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="fill-random-dialog">
          <DialogHeader>
            <DialogTitle>{t("fill.title", { roundNumber })}</DialogTitle>
            <DialogDescription>{t("fill.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3" style={{ fontSize: "0.8125rem" }}>
            {real && (
              <p role="alert" className="bg-alert warn" data-testid="fill-random-real">
                {t("fill.realWarning")}
              </p>
            )}
            <div>
              <label htmlFor={`${ids}-draw`} style={{ display: "block", fontWeight: 600, marginBottom: 4 }}>
                {t("fill.drawRate")}
              </label>
              <input
                id={`${ids}-draw`}
                type="number"
                min={0}
                max={100}
                step={5}
                inputMode="numeric"
                className="bg-input"
                style={{ width: 96 }}
                value={drawPercent}
                onChange={(e) => setDrawPercent(e.target.value)}
                aria-describedby={`${ids}-draw-hint`}
              />
              <p id={`${ids}-draw-hint`} style={{ margin: "4px 0 0", color: "var(--bg-muted)" }}>
                {t("fill.drawRateHint")}
              </p>
            </div>
            <div>
              <label htmlFor={`${ids}-seed`} style={{ display: "block", fontWeight: 600, marginBottom: 4 }}>
                {t("fill.seed")}
              </label>
              <input
                id={`${ids}-seed`}
                type="text"
                inputMode="numeric"
                className="bg-input"
                style={{ width: 160 }}
                value={seed}
                placeholder={t("fill.seedPlaceholder")}
                onChange={(e) => setSeed(e.target.value)}
                aria-describedby={`${ids}-seed-hint`}
              />
              <p id={`${ids}-seed-hint`} style={{ margin: "4px 0 0", color: "var(--bg-muted)" }}>
                {t("fill.seedHint")}
              </p>
            </div>
            <label htmlFor={`${ids}-overwrite`} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <Checkbox
                id={`${ids}-overwrite`}
                checked={overwrite}
                onCheckedChange={(checked) => setOverwrite(checked === true)}
              />
              <span>{t("fill.overwrite")}</span>
            </label>
            <p style={{ margin: 0, color: "var(--bg-muted)" }}>{t("fill.knockoutHint")}</p>
          </div>
          <DialogFooter>
            <button type="button" className="bg-btn ghost" onClick={() => setOpen(false)} disabled={working}>
              {tc("cancel")}
            </button>
            <button
              type="button"
              className="bg-btn acc"
              onClick={() => void handleFill()}
              disabled={working || body === null}
              data-testid="fill-random-confirm"
            >
              {working ? t("fill.working") : t("fill.confirm")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={() => blocked.dismiss()}
        actionIds={[]}
      />
    </>
  );
}
