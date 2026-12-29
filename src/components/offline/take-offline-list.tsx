"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchRemotePage, refusalText, type RemotePage } from "./sync-api";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { remoteRowAction, serverDownloadUrl } from "./sync-logic";
import { SyncBlockDialog } from "./sync-block-dialog";
import type { SyncActionOutcome } from "./use-offline-sync";

/**
 * "Take offline" (Phase 3b, B): the connected user's tournaments or events
 * on the server, paginated and searchable (an external pool), each with
 * what this laptop can do — take offline, download again (checked out to
 * this device but missing here), already here, or held by another device.
 */
export function TakeOfflineList({
  onAction,
  busy,
  serverUrl = null,
}: {
  onAction: (action: "takeOffline" | "downloadAgain", kind: "tournament" | "event", id: string) => Promise<SyncActionOutcome>;
  busy: string | null;
  /** The connected server (its /download is the way out of an outdated app). */
  serverUrl?: string | null;
}) {
  const t = useTranslations("offlineBinary");
  const [kind, setKind] = useState<"tournament" | "event">("tournament");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [reload, setReload] = useState(0);
  // The answer with the request it answers: loading while they differ.
  const [result, setResult] = useState<{ key: string; data: RemotePage | null } | null>(null);
  const key = `${kind}|${page}|${submitted}|${reload}`;
  const loading = result?.key !== key;
  const data = result?.data ?? null;

  useEffect(() => {
    let cancelled = false;
    fetchRemotePage(kind, page, submitted)
      .then((r) => {
        if (cancelled) return;
        setResult({ key, data: r.ok ? r.data : null });
        if (!r.ok) toast.error(refusalText(r, t("remote.loadFailed")));
      })
      .catch(() => {
        if (cancelled) return;
        setResult({ key, data: null });
        toast.error(t("remote.loadFailed"));
      });
    return () => {
      cancelled = true;
    };
  }, [key, kind, page, submitted, t]);

  const [blocked, setBlocked] = useState<{ block: BlockPayload; action: "takeOffline" | "downloadAgain"; id: string } | null>(null);
  const downloadUrl = serverDownloadUrl(serverUrl);

  async function handle(action: "takeOffline" | "downloadAgain", id: string) {
    const r = await onAction(action, kind, id);
    if (r.ok) toast.success(action === "takeOffline" ? t("remote.taken") : t("remote.downloaded"));
    // A refusal with a way out (outdated app, busy): the explained block (finding 73).
    else if (r.block) setBlocked({ block: r.block, action, id });
    else toast.error(r.serverMessage && r.serverMessage !== r.error ? `${r.error || t("remote.takeFailed")} (${r.serverMessage})` : r.error || t("remote.takeFailed"));
    setReload((n) => n + 1);
  }

  return (
    <Card data-testid="sync-take-offline">
      <SyncBlockDialog
        block={blocked?.block ?? null}
        onClose={() => setBlocked(null)}
        handlers={{
          ...(downloadUrl ? { openDownload: () => void window.open(downloadUrl, "_blank", "noopener,noreferrer") } : {}),
          ...(blocked ? { retrySyncAction: () => void handle(blocked.action, blocked.id) } : {}),
        }}
      />
      <CardHeader>
        <CardTitle>{t("remote.title")}</CardTitle>
        <CardDescription>{t("remote.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Tabs value={kind} onValueChange={(v) => { setKind(v as "tournament" | "event"); setPage(1); }}>
          <TabsList>
            <TabsTrigger value="tournament" className="text-foreground">{t("remote.tournaments")}</TabsTrigger>
            <TabsTrigger value="event" className="text-foreground">{t("remote.events")}</TabsTrigger>
          </TabsList>
        </Tabs>
        <form
          className="flex gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSubmitted(query);
          }}
        >
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("remote.searchPlaceholder")} aria-label={t("remote.searchPlaceholder")} />
          <Button type="submit" variant="outline" aria-label={t("remote.search")}>
            <Search className="size-4" aria-hidden="true" />
          </Button>
        </form>
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {t("remote.loading")}
          </p>
        ) : !data || data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("remote.empty")}</p>
        ) : (
          <ul className="divide-y" data-testid="sync-remote-list">
            {data.items.map((item) => {
              const action = remoteRowAction(item.state);
              const rowBusy = busy === `${kind}:${item.id}`;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="sync-remote-row" data-state={item.state}>
                  <span className="min-w-0 flex-1 font-medium" dir="auto" style={{ overflowWrap: "anywhere" }}>
                    {item.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {kind === "event" ? t("remote.tournamentCount", { count: Number(item.detail ?? 0) }) : item.detail}
                  </span>
                  {action === "takeOffline" || action === "downloadAgain" ? (
                    <Button size="sm" onClick={() => handle(action, item.id)} disabled={busy !== null}>
                      {rowBusy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
                      {t(`remote.action.${action}`)}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t(`remote.state.${item.state}`, { device: item.heldDevice ?? "?" })}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {data ? <PaginationControls page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} /> : null}
      </CardContent>
    </Card>
  );
}
