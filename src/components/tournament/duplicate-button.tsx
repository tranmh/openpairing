"use client";

/**
 * The overview's "Duplicate": a plain copy (settings, players, teams; no
 * rounds) or a TEST COPY (docs/plans/arbiter-flexibility.md, Phase 6) — a
 * private rehearsal, always a draft, never public, rated or mailed, which can
 * carry the rounds and results so far and be filled with random results.
 * `initialMode` (from `?duplicate=test|copy`, a block's workaround link)
 * opens the dialog with that choice.
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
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
import { copyTournament } from "./duplicate-api";
import { duplicateBody, duplicateTarget, type DuplicateMode } from "./duplicate-logic";

interface DuplicateButtonProps {
  tournamentId: string;
  /** Rounds exist: "include rounds and results" starts checked. */
  hasRounds?: boolean;
  initialMode?: DuplicateMode | null;
}

export function DuplicateButton({ tournamentId, hasRounds = false, initialMode = null }: DuplicateButtonProps) {
  const router = useRouter();
  const t = useTranslations("tournament");
  const tt = useTranslations("testCopy");
  const tc = useTranslations("common");
  const ids = useId();
  const [open, setOpen] = useState(initialMode !== null);
  const [mode, setMode] = useState<DuplicateMode>(initialMode ?? "copy");
  const [withRounds, setWithRounds] = useState(hasRounds);
  const [loading, setLoading] = useState(false);
  const blocked = useBlockedAction();

  async function handleDuplicate() {
    setLoading(true);
    try {
      const res = await copyTournament(tournamentId, duplicateBody(mode, withRounds));
      if (!res.ok) {
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) {
          setOpen(false);
          blocked.present({ block, sent: [], retry: async () => {} });
          return;
        }
        toast.error(t("duplicateFailed"));
        return;
      }
      setOpen(false);
      if (mode === "test") toast.success(tt("copy.created"));
      router.push(duplicateTarget(mode, res.data.id));
    } catch {
      toast.error(t("duplicateFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={loading} data-testid="duplicate-tournament">
        {loading ? t("duplicating") : t("duplicate")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="duplicate-dialog">
          <DialogHeader>
            <DialogTitle>{tt("copy.title")}</DialogTitle>
            <DialogDescription>{tt("copy.description")}</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-3" style={{ border: 0, padding: 0, margin: 0, fontSize: "0.8125rem" }}>
            <legend className="sr-only">{tt("copy.kind")}</legend>
            <label htmlFor={`${ids}-copy`} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <input
                id={`${ids}-copy`}
                type="radio"
                name={`${ids}-mode`}
                value="copy"
                checked={mode === "copy"}
                onChange={() => setMode("copy")}
                style={{ marginTop: 3 }}
                data-testid="duplicate-mode-copy"
              />
              <span>
                <strong>{tt("copy.plain")}</strong>
                <br />
                <span style={{ color: "var(--bg-muted)" }}>{tt("copy.plainHint")}</span>
              </span>
            </label>
            <label htmlFor={`${ids}-test`} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <input
                id={`${ids}-test`}
                type="radio"
                name={`${ids}-mode`}
                value="test"
                checked={mode === "test"}
                onChange={() => setMode("test")}
                style={{ marginTop: 3 }}
                data-testid="duplicate-mode-test"
              />
              <span>
                <strong>{tt("copy.test")}</strong>
                <br />
                <span style={{ color: "var(--bg-muted)" }}>{tt("copy.testHint")}</span>
              </span>
            </label>
            <label
              htmlFor={`${ids}-rounds`}
              style={{
                display: "flex",
                gap: 8,
                alignItems: "flex-start",
                marginLeft: 24,
                opacity: mode === "test" ? 1 : 0.6,
              }}
            >
              <Checkbox
                id={`${ids}-rounds`}
                checked={mode === "test" && withRounds}
                disabled={mode !== "test"}
                onCheckedChange={(checked) => setWithRounds(checked === true)}
                data-testid="duplicate-with-rounds"
              />
              <span>
                {tt("copy.withRounds")}
                <br />
                <span style={{ color: "var(--bg-muted)" }}>{tt("copy.withRoundsHint")}</span>
              </span>
            </label>
          </fieldset>
          <DialogFooter>
            <button type="button" className="bg-btn ghost" onClick={() => setOpen(false)} disabled={loading}>
              {tc("cancel")}
            </button>
            <button
              type="button"
              className="bg-btn acc"
              onClick={() => void handleDuplicate()}
              disabled={loading}
              data-testid="duplicate-confirm"
            >
              {loading ? t("duplicating") : mode === "test" ? tt("copy.createTest") : tt("copy.createPlain")}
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
