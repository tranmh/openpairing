"use client";

/**
 * Stage stepper for the arbiter's manage surface (Phase 9,
 * docs/plans/multi-stage-pipeline.md §Transition flow (arbiter): "manage surface
 * gets a stage stepper header").
 *
 * Renders the pipeline in index order with a status icon per stage, marks the
 * stage rounds currently go into, badges inserted Stichkampf mini-stages, and
 * offers "Stufe wiedereröffnen" on a COMPLETED stage whose successors are still
 * unplayed.
 *
 * **A single-stage tournament renders `null`** — no wrapper, no `<nav>`, nothing.
 * Every classic tournament has exactly one stage after the Phase-1 backfill, so
 * this is the zero-DOM-change guarantee for the ~all of them; it is pinned by
 * `__tests__/stage-transition-render.test.tsx`.
 *
 * Which stages *may* be reopened is decided by the pure `buildStepperItems`
 * (stage-transition-model.ts); the API re-checks the same precondition inside its
 * write transaction, so this is an affordance filter, never the guard.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Circle, Dot, Loader2, Undo2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  buildStepperItems,
  showStepper,
  type StepperItem,
  type StepperStage,
} from "./stage-transition-model";
import { apiFetch } from "@/lib/client/api-fetch";

export interface StageStepperProps {
  tournamentId: string;
  stages: StepperStage[];
  activeStageId: string | null;
  /** Foreign ARBITER / OPERATIONS collaborator: no reopen affordance. */
  readOnly?: boolean;
}

function StatusIcon({ status }: { status: StepperStage["status"] }) {
  const common = { size: 14, "aria-hidden": true } as const;
  if (status === "COMPLETED") return <Check {...common} />;
  if (status === "ACTIVE") return <Dot {...common} />;
  return <Circle {...common} />;
}

/**
 * One stepper cell. Exported so the render tests can snapshot a cell without a
 * portal-backed dialog in the tree (react-dom/server does not render portals).
 */
export function StageStepperItem({
  item,
  reopenSlot,
}: {
  item: StepperItem;
  reopenSlot?: React.ReactNode;
}) {
  const t = useTranslations("stages");
  return (
    <li
      data-testid="stage-stepper-item"
      data-stage-index={item.index}
      data-stage-status={item.status}
      {...(item.current ? { "aria-current": "step" as const } : {})}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: 999,
        border: `1px solid ${item.current ? "var(--bg-accent)" : "var(--bg-rule)"}`,
        background: item.current ? "var(--bg-accent-lo)" : "transparent",
        color: item.status === "PENDING" ? "var(--bg-muted)" : "inherit",
        fontSize: "0.75rem",
        whiteSpace: "nowrap",
      }}
    >
      <StatusIcon status={item.status} />
      <span>{t("stepper.stageLabel", { index: item.index + 1, name: item.name })}</span>
      {item.isPlayoff && (
        <span
          style={{
            fontSize: "0.625rem",
            textTransform: "uppercase",
            letterSpacing: 0.5,
            color: "var(--bg-muted)",
          }}
        >
          {t("stepper.playoffBadge")}
        </span>
      )}
      <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
        {t(`stepper.status.${item.status}`)}
        {item.roundCount > 0
          ? ` · ${t("stepper.roundsPlayed", { count: item.roundCount })}`
          : ""}
      </span>
      {reopenSlot}
    </li>
  );
}

/** Confirm-gated `POST .../reopen` for one COMPLETED stage. */
export function StageReopenButton({
  tournamentId,
  stage,
  onReopened,
}: {
  tournamentId: string;
  stage: StepperStage;
  onReopened?: () => void;
}) {
  const t = useTranslations("stages");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);

  async function reopen() {
    setWorking(true);
    try {
      // Body read leniently on both arms (was `res.json().catch(() => ({}))`
      // before the ok check); only `error` is used, on failure.
      const res = await apiFetch(
        `/api/tournaments/${tournamentId}/stages/${stage.id}/reopen`,
        { method: "POST", parse: "lenient", errorBody: "lenient" },
      );
      if (!res.ok) {
        // 409 reopenBlocked / reopenPlayoffBlocked: the server's own sentence
        // already names the fix (delete the played rounds first), so it is shown
        // verbatim rather than re-worded here.
        toast.error(res.error ?? tc("internalServerError"));
        return;
      }
      toast.success(t("stepper.reopenSuccess"));
      setOpen(false);
      onReopened?.();
    } catch {
      toast.error(tc("networkError"));
    } finally {
      setWorking(false);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        className="bg-btn ghost sm"
        aria-label={`${t("stepper.reopen")} — ${stage.name}`}
        title={t("stepper.reopen")}
        onClick={() => setOpen(true)}
        style={{ padding: "0 6px", height: 20, fontSize: "0.6875rem" }}
      >
        <Undo2 size={12} aria-hidden />
      </button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("stepper.reopenTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("stepper.reopenBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={reopen} disabled={working}>
            {working && <Loader2 size={14} className="animate-spin" aria-hidden />}
            {t("stepper.reopenConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function StageStepper({
  tournamentId,
  stages,
  activeStageId,
  readOnly = false,
}: StageStepperProps) {
  const t = useTranslations("stages");
  const router = useRouter();

  if (!showStepper(stages)) return null;

  const items = buildStepperItems(stages, activeStageId, { readOnly });

  return (
    <nav
      aria-label={t("stepper.navLabel")}
      data-testid="stage-stepper"
      className="print:hidden"
      style={{ overflowX: "auto" }}
    >
      <ol
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
          listStyle: "none",
          margin: 0,
          padding: 0,
        }}
      >
        {items.map((item) => (
          <StageStepperItem
            key={item.id}
            item={item}
            reopenSlot={
              item.canReopen ? (
                <StageReopenButton
                  tournamentId={tournamentId}
                  stage={item}
                  onReopened={() => router.refresh()}
                />
              ) : undefined
            }
          />
        ))}
      </ol>
    </nav>
  );
}
