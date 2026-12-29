"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { visibleWorkarounds, type BlockPayload, type WorkaroundPayload } from "./blocks-logic";

/**
 * The one dialog for every explained block (docs/plans/arbiter-flexibility.md):
 * what is blocked and why, and then either what accepting does plus an
 * "Accept and continue" button (overridable blocks), or the ways out (a
 * button per workaround). Plain language for an arbiter under time pressure;
 * the technical detail (a raw engine message) is folded away.
 *
 * Link workarounds navigate; action workarounds call `onWorkaround` (the view
 * closes the dialog). A view passes `actionIds` — the actions it can perform —
 * and the others are not offered.
 */
export function BlockedActionDialog({
  block,
  working,
  onAccept,
  onCancel,
  onWorkaround,
  actionIds,
}: {
  block: BlockPayload | null;
  working: boolean;
  onAccept: () => void;
  onCancel: () => void;
  onWorkaround: (workaround: WorkaroundPayload) => void;
  actionIds: readonly string[];
}) {
  const t = useTranslations("blocks");

  if (!block) return null;

  return (
    <AlertDialog open onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-lg" data-testid="blocked-action-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("dialog.title")}</AlertDialogTitle>
          <AlertDialogDescription data-testid="blocked-action-reason">{block.reason}</AlertDialogDescription>
        </AlertDialogHeader>

        <BlockedActionBody
          block={block}
          working={working}
          onWorkaround={onWorkaround}
          actionIds={actionIds}
        />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={working} data-testid="blocked-action-cancel">
            {t("dialog.cancel")}
          </AlertDialogCancel>
          {block.overridable && (
            <button
              type="button"
              className="bg-btn acc"
              disabled={working}
              onClick={onAccept}
              data-testid="blocked-action-accept"
            >
              {t("dialog.accept")}
            </button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * The dialog's body below the reason: the technical detail, what accepting
 * does, the workaround buttons. Exported for the static render test (the
 * dialog itself lives in a portal).
 */
export function BlockedActionBody({
  block,
  working,
  onWorkaround,
  actionIds,
}: {
  block: BlockPayload;
  working: boolean;
  onWorkaround: (workaround: WorkaroundPayload) => void;
  actionIds: readonly string[];
}) {
  const t = useTranslations("blocks");
  const workarounds = visibleWorkarounds(block, actionIds);

  return (
    <>
      {block.detail && (
        <details className="text-sm text-muted-foreground">
          <summary>{t("dialog.detail")}</summary>
          <p style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{block.detail}</p>
        </details>
      )}

      {block.overridable && block.consequence && (
        <div role="note" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <p style={{ fontWeight: 600, marginBottom: 4 }}>{t("dialog.whatHappens")}</p>
          <p data-testid="blocked-action-consequence">{block.consequence}</p>
        </div>
      )}

      {workarounds.length > 0 && (
        <div className="text-sm">
          <p style={{ fontWeight: 600, marginBottom: 6 }}>{t("dialog.workaroundsTitle")}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {workarounds.map((w) =>
              w.kind === "link" && w.href ? (
                <Link key={w.id} href={w.href} className="bg-btn ghost sm" data-testid={`blocked-workaround-${w.id}`}>
                  {w.label}
                </Link>
              ) : (
                <button
                  key={w.id}
                  type="button"
                  className="bg-btn ghost sm"
                  disabled={working}
                  onClick={() => onWorkaround(w)}
                  data-testid={`blocked-workaround-${w.id}`}
                >
                  {w.label}
                </button>
              ),
            )}
          </div>
        </div>
      )}
    </>
  );
}
