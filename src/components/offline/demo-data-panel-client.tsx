"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import type { DemoDataStatus } from "@/lib/offline/demo-data/status";
import { demoDataView, progressPercent } from "./demo-data-logic";
import { useDemoData } from "./use-demo-data";

interface DemoDataPanelClientProps {
  initial: DemoDataStatus;
  listEmpty: boolean;
}

/** The client part of `DemoDataPanel` (see there). */
export function DemoDataPanelClient({ initial, listEmpty }: DemoDataPanelClientProps) {
  const t = useTranslations("offlineDemoData");
  const router = useRouter();
  const { status, pending, changed, load, remove, dismissChanged } = useDemoData(initial, (settled) => {
    if (settled.state === "loaded") toast.success(t("loadedToast", { count: settled.tournamentCount }));
    else if (settled.state === "none") toast.success(t("removedToast"));
    else if (settled.state === "failed") toast.error(t("failedToast"));
    else toast.error(t("incompleteToast"));
    if (settled.keptUserCount) toast.info(t("keptUsersToast", { count: settled.keptUserCount }));
    router.refresh();
  });
  const view = demoDataView(status, listEmpty);

  async function handleLoad() {
    try {
      const r = await load();
      if (!r.ok) toast.error(r.error || t("loadFailed"));
    } catch {
      toast.error(t("loadFailed"));
    }
  }

  async function handleRemove(confirmChanged: boolean) {
    try {
      const r = await remove(confirmChanged);
      if (!r.ok) toast.error(r.error || t("removeFailed"));
    } catch {
      toast.error(t("removeFailed"));
    }
  }

  const changedDialog = (
    <AlertDialog open={changed !== null} onOpenChange={(open) => !open && dismissChanged()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("changedTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("changedDescription")}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="list-disc space-y-1 ps-5 text-sm" data-testid="demo-data-changed-list">
          {(changed ?? []).map((tournament) => (
            <li key={tournament.id} dir="auto">
              {tournament.name}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => handleRemove(true)}>
            {t("changedConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (view === "hidden") return null;

  if (view === "progress") {
    const percent = progressPercent(status);
    const label = status.state === "loading" ? t("loadingLabel") : t("removingLabel");
    return (
      <Card className="mb-6" data-testid="demo-data-progress">
        <CardContent className="flex flex-col gap-3 py-6">
          <p className="flex items-center gap-2 text-sm font-medium" role="status" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {label}
          </p>
          <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-2 w-full overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-primary transition-[width] motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">{t("progressHint")}</p>
        </CardContent>
      </Card>
    );
  }

  if (view === "offer") {
    return (
      <Card className="mb-6" data-testid="demo-data-offer">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Sparkles className="h-5 w-5 shrink-0" aria-hidden="true" />
            {t("offerTitle")}
          </CardTitle>
          <CardDescription>{t("offerDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
            <li>{t("offerWhat")}</li>
            <li>{t("offerRemovable")}</li>
            <li>{t("offerDuration")}</li>
          </ul>
          <div>
            <Button onClick={handleLoad} disabled={pending}>
              {pending && <Loader2 className="me-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {t("offerButton")}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // `loaded` or `problem`: one discreet line with "remove".
  const message =
    view === "loaded"
      ? t("loadedLine", { count: status.tournamentCount })
      : status.state === "failed"
        ? t("failedLine")
        : t("incompleteLine");
  return (
    <div
      className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground"
      data-testid="demo-data-loaded"
      role={view === "problem" ? "alert" : undefined}
    >
      <span>{message}</span>
      <Button variant="outline" size="sm" onClick={() => handleRemove(false)} disabled={pending}>
        <Trash2 className="me-2 h-4 w-4" aria-hidden="true" />
        {t("removeButton")}
      </Button>
      {changedDialog}
    </div>
  );
}
