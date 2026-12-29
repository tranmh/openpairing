"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteRatingList, fetchRatingLists, refusalText, startRatingDownload, type RatingListsAnswer } from "./sync-api";
import { downloadPercent, failedRatingJob, formatMegabytes, ratingListsNeedArbiter } from "./sync-logic";

export const RATING_JOB_POLL_MS = 1_500;

/**
 * Rating lists from openpairing.org (Phase 3b, D): the server's lists with
 * their size and whether the copy here is current, a download / update with
 * progress (one at a time; the player search keeps the old copy until the
 * new one is complete), and Remove for a downloaded list. A download that
 * failed stays on the card until the next one (finding 79): what happened,
 * how far it got, and Resume (an interrupted one: continues after the last
 * verified entry) or Try again. Only an arbiter account may download
 * (docs/plans/offline-arbiter-activity.md): for any other account the card
 * says so, known from the stored connection before any request, or from the
 * refusal (ARBITER_ACCOUNT_REQUIRED) of an account changed since the connect.
 */
export function RatingListsCard({ connected, arbiterAccount = true }: { connected: boolean; arbiterAccount?: boolean }) {
  const t = useTranslations("offlineBinary");
  const format = useFormatter();
  const [data, setData] = useState<RatingListsAnswer | null>(null);
  const [working, setWorking] = useState(false);

  async function load() {
    const r = await fetchRatingLists();
    if (r.ok) setData(r.data);
    else toast.error(refusalText(r, t("ratingLists.loadFailed")));
  }

  useEffect(() => {
    let cancelled = false;
    fetchRatingLists()
      .then((r) => {
        if (cancelled) return;
        if (r.ok) setData(r.data);
        else toast.error(refusalText(r, t("ratingLists.loadFailed")));
      })
      .catch(() => !cancelled && toast.error(t("ratingLists.loadFailed")));
    return () => {
      cancelled = true;
    };
  }, [connected, t]);

  const running = data?.job?.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void fetchRatingLists().then((r) => {
        if (!r.ok) return;
        setData(r.data);
        const job = r.data.job;
        if (job && job.state === "done") toast.success(t("ratingLists.done"));
        if (job && job.state === "failed") toast.error(t(`errors.${job.error?.code ?? "UNKNOWN"}`, { code: job.error?.code ?? "", ...(job.error?.params ?? {}) }));
      });
    }, RATING_JOB_POLL_MS);
    return () => clearInterval(timer);
  }, [running, t]);

  async function handleDownload(remoteId: string, resume = false) {
    setWorking(true);
    try {
      const r = await startRatingDownload(remoteId, undefined, { resume });
      if (!r.ok) toast.error(refusalText(r, t("ratingLists.startFailed")));
      await load();
    } catch {
      toast.error(t("ratingLists.startFailed"));
    } finally {
      setWorking(false);
    }
  }

  async function handleDelete(remoteId: string) {
    setWorking(true);
    try {
      const r = await deleteRatingList(remoteId);
      if (!r.ok) toast.error(r.error || t("ratingLists.deleteFailed"));
      else toast.success(t("ratingLists.deleted"));
      await load();
    } catch {
      toast.error(t("ratingLists.deleteFailed"));
    } finally {
      setWorking(false);
    }
  }

  const job = data?.job ?? null;
  const failed = failedRatingJob(job, data?.remote ?? []);
  const downloadedIds = new Set((data?.local ?? []).map((l) => l.remoteId));
  const needsArbiter = ratingListsNeedArbiter({ connected, arbiterAccount, remoteErrorCode: data?.remoteError?.code ?? null, failedCode: failed?.code ?? null });

  return (
    <Card data-testid="sync-rating-lists">
      <CardHeader>
        <CardTitle>{t("ratingLists.title")}</CardTitle>
        <CardDescription>{t("ratingLists.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {running && job ? (
          <div role="status" className="space-y-1" data-testid="sync-rating-progress">
            <p className="text-sm">{t("ratingLists.progress", { received: job.received, total: job.total, percent: downloadPercent(job.received, job.total) })}</p>
            <progress className="h-2 w-full" max={100} value={downloadPercent(job.received, job.total)} aria-label={t("ratingLists.progressLabel")} />
          </div>
        ) : null}
        {needsArbiter ? (
          <p role="alert" className="rounded-md border border-destructive/50 p-3 text-sm" data-testid="sync-rating-arbiter-required">
            {t("errors.ARBITER_ACCOUNT_REQUIRED")}
          </p>
        ) : null}
        {failed && !needsArbiter ? (
          <div role="alert" className="space-y-2 rounded-md border border-destructive/50 p-3" data-testid="sync-rating-failed" data-code={failed.code}>
            <p className="text-sm font-medium">{t("ratingLists.failed", { list: failed.list ? `${t(`ratingLists.type.${failed.list.type}`)}${failed.list.validityPeriod ? ` (${failed.list.validityPeriod})` : ""}` : "" })}</p>
            <p className="text-sm">{t(`errors.${failed.code}`, { code: failed.code, ...failed.params })}</p>
            {failed.resumable ? <p className="text-xs text-muted-foreground">{t("ratingLists.interruptedHint")}</p> : null}
            {failed.list && connected ? (
              <div className="flex flex-wrap gap-2">
                {failed.resumable ? (
                  <Button size="sm" onClick={() => handleDownload(failed.remoteId, true)} disabled={working} data-testid="sync-rating-resume">
                    <Download className="size-4" aria-hidden="true" />
                    {t("ratingLists.resume")}
                  </Button>
                ) : null}
                <Button size="sm" variant={failed.resumable ? "outline" : "default"} onClick={() => handleDownload(failed.remoteId)} disabled={working} data-testid="sync-rating-retry">
                  <RotateCcw className="size-4" aria-hidden="true" />
                  {failed.resumable ? t("ratingLists.startOver") : t("ratingLists.retry")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {!connected ? <p className="text-sm text-muted-foreground">{t("ratingLists.notConnected")}</p> : null}
        {data?.remoteError && !needsArbiter ? <p className="text-sm text-destructive">{data.remoteError.error}</p> : null}
        {connected && !needsArbiter && data && data.remote.length === 0 && !data.remoteError ? <p className="text-sm text-muted-foreground">{t("ratingLists.noneOnServer")}</p> : null}
        {data && data.remote.length > 0 ? (
          <ul className="divide-y" data-testid="sync-rating-remote">
            {data.remote.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-update={l.update}>
                <span className="min-w-0 flex-1 font-medium">
                  {t(`ratingLists.type.${l.type}`)} {l.validityPeriod ? `(${l.validityPeriod})` : ""}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("ratingLists.size", { count: l.entryCount, mb: formatMegabytes(l.approxBytes) })}
                </span>
                <span className="text-xs">{t(`ratingLists.update.${l.update}`)}</span>
                {l.update !== "current" ? (
                  <Button size="sm" onClick={() => handleDownload(l.id)} disabled={working || running}>
                    {working ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
                    {l.update === "update-available" ? t("ratingLists.updateAction") : t("ratingLists.download")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {data && data.local.length > 0 ? (
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">{t("ratingLists.onThisComputer")}</h3>
            <ul className="divide-y" data-testid="sync-rating-local">
              {data.local.map((l) => (
                <li key={l.remoteId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0 flex-1">
                    {t(`ratingLists.type.${l.type}`)} {l.validityPeriod ? `(${l.validityPeriod})` : ""}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("ratingLists.downloadedAt", {
                      count: l.entryCount,
                      at: l.downloadedAt ? format.dateTime(new Date(l.downloadedAt), { dateStyle: "medium" }) : "?",
                    })}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => handleDelete(l.remoteId)} disabled={working || (running && job?.remoteId === l.remoteId) || !downloadedIds.has(l.remoteId)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                    {t("ratingLists.remove")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
