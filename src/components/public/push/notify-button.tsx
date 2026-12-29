"use client";

/**
 * "Notify me" on every public tournament tab (docs/plans/web-push-notifications.md
 * §6, Journeys A–E). Mounted by src/app/public/tournaments/[slugOrId]/layout.tsx
 * only when push is configured (Journey E: no VAPID keys → no button) and only
 * for published tournaments (the layout 404s for drafts and test copies).
 *
 * The bell is filled and shows a count when this device follows something in
 * this tournament. `?follow=<playerId>` (the bell link on a player's page)
 * opens the dialog with that player ticked.
 *
 * The name list (players with team names, teams) is not part of the page: it
 * is loaded from …/push/targets when the dialog is first opened, then kept for
 * the visit, so a public page view costs no player query.
 */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Bell, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotifyDialog, type PushListStatus } from "./notify-dialog";
import { readFollowParam, type PushPlayerOption, type PushTeamOption } from "./push-logic";
import { fetchTargets } from "./push-api";
import { usePushFollow, type SaveOutcome } from "./use-push-follow";
import { useFollowSelection } from "./use-follow-selection";

export interface NotifyButtonProps {
  slugOrId: string;
  vapidPublicKey: string;
  isTeam: boolean;
}

interface NameList {
  players: PushPlayerOption[];
  teams: PushTeamOption[];
}

export function NotifyButton({ slugOrId, vapidPublicKey, isTeam }: NotifyButtonProps) {
  const t = useTranslations("publicPush");
  const searchParams = useSearchParams();
  const push = usePushFollow({ slugOrId, vapidPublicKey });
  const selection = useFollowSelection();
  const [open, setOpen] = useState(false);
  const [consumedFollow, setConsumedFollow] = useState<string | null>(null);
  const [listStatus, setListStatus] = useState<PushListStatus>("idle");
  const [list, setList] = useState<NameList>({ players: [], teams: [] });
  // The list once loaded (also read by the open effect's promise) and the
  // request in flight, so the list is fetched at most once at a time.
  const loaded = useRef<NameList | null>(null);
  const loading = useRef<Promise<NameList | null> | null>(null);

  const followParam = searchParams.get("follow")?.trim() || null;

  // The `?follow=` id the open dialog was seeded with; its player is resolved
  // once the name list is there.
  const [openedWith, setOpenedWith] = useState<string | null>(null);

  function openDialog(withPlayerId: string | null) {
    selection.reset(push.saved, null);
    setOpenedWith(withPlayerId);
    setOpen(true);
  }

  /** Loads the name list unless it is already there (or on its way). */
  function loadList(): Promise<NameList | null> {
    if (loaded.current) return Promise.resolve(loaded.current);
    if (loading.current) return loading.current;
    setListStatus("loading");
    const request = fetchTargets(slugOrId)
      .catch(() => null)
      .then((result) => {
        loading.current = null;
        if (result?.kind !== "ok") {
          setListStatus("error");
          return null;
        }
        const next = { players: result.players, teams: result.teams };
        loaded.current = next;
        setList(next);
        setListStatus("ready");
        return next;
      });
    loading.current = request;
    return request;
  }

  function followPlayerIn(names: NameList | null, id: string | null): PushPlayerOption | null {
    return names ? readFollowParam({ get: () => id }, names.players) : null;
  }

  // `?follow=` opens the dialog once per value (also after a client-side
  // navigation to another player's bell link), never again on close. Done
  // while rendering (React's "adjust state when a prop changes"), not in an
  // effect; it waits for the browser check so the right state body shows.
  if (followParam && followParam !== consumedFollow && push.phase !== "checking") {
    setConsumedFollow(followParam);
    openDialog(followParam);
  }

  // On open: load the name list (first opening only) and ask the server what
  // the device follows (it may have changed in another tab); then seed the
  // draft with both, unless the person already ticked something.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const savedAtOpen = push.saved;
    void Promise.all([push.refresh(), loadList()]).then(([targets, names]) => {
      if (cancelled) return;
      const player = followPlayerIn(names, openedWith);
      if (targets || player) selection.reseedIfUntouched(targets ?? savedAtOpen, player);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open]);

  function retryList() {
    void loadList().then((names) => {
      const player = followPlayerIn(names, openedWith);
      if (player) selection.reseedIfUntouched(push.saved, player);
    });
  }

  function report(outcome: SaveOutcome, stopped: boolean) {
    switch (outcome.kind) {
      case "ok":
        if (stopped) {
          toast.success(t("toast.stopped"));
        } else {
          toast.success(t("toast.saved"), { description: t("toast.savedHint"), duration: 10_000 });
        }
        setOpen(false);
        return;
      case "rateLimited":
        toast.error(outcome.error || t("toast.rateLimited"));
        return;
      case "unavailable":
        toast.error(outcome.error || t("toast.unavailable"));
        return;
      case "invalid":
        toast.error(outcome.error || t("toast.invalid"));
        return;
      case "failed":
        toast.error(outcome.error || t("toast.failed"));
        return;
      case "permissionDismissed":
        toast.error(t("toast.permissionDismissed"));
        return;
      case "permissionDenied":
        toast.error(t("toast.permissionDenied"));
        return;
      case "subscribeFailed":
        toast.error(t("toast.subscribeFailed"));
        return;
      case "workerUnavailable":
        toast.error(t("error.body"));
        return;
      case "network":
        toast.error(t("toast.network"));
        return;
    }
  }

  async function handleSave() {
    report(await push.save(selection.selected), false);
  }

  async function handleStopAll() {
    const outcome = await push.stopAll();
    if (outcome.kind === "ok") selection.clear();
    report(outcome, true);
  }

  const count = push.saved.length;
  const active = count > 0;
  const Icon = active ? BellRing : Bell;

  return (
    <>
      <Button
        type="button"
        variant={active ? "secondary" : "ghost"}
        size="sm"
        className="gap-1.5 print:hidden"
        onClick={() => openDialog(null)}
        aria-haspopup="dialog"
        aria-label={active ? t("buttonActive", { count }) : t("button")}
        data-testid="notify-button"
        data-active={active ? "true" : "false"}
      >
        <Icon className="h-4 w-4" aria-hidden="true" fill={active ? "currentColor" : "none"} />
        {t("button")}
        {active && (
          <span
            aria-hidden="true"
            data-testid="notify-count"
            className="ms-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[0.7rem] font-semibold leading-5 text-primary-foreground"
          >
            {count}
          </span>
        )}
      </Button>
      <NotifyDialog
        open={open}
        onOpenChange={setOpen}
        phase={push.phase}
        listStatus={listStatus}
        onRetryList={retryList}
        isTeam={isTeam}
        players={list.players}
        teams={isTeam ? list.teams : []}
        saved={push.saved}
        selected={selection.selected}
        query={selection.query}
        refused={selection.refused}
        busy={push.busy}
        onQueryChange={selection.setQuery}
        onToggle={selection.toggle}
        onSave={() => void handleSave()}
        onStopAll={() => void handleStopAll()}
      />
    </>
  );
}
