"use client";

/**
 * The "Notify me" dialog (docs/plans/web-push-notifications.md §6): one body
 * per state (Journeys A–E). `NotifyDialogBody` is exported so the states can
 * be rendered without the dialog's portal (__tests__/notify-dialog.test.tsx).
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canPick,
  filterPlayers,
  hasTarget,
  isLimitReached,
  MAX_PUSH_FOLLOW_TARGETS,
  sameTargets,
  type PushFollowTargetView,
  type PushPlayerOption,
  type PushTeamOption,
} from "./push-logic";
import type { PushPhase } from "./use-push-follow";

/** The name list, loaded from …/push/targets when the dialog is first opened. */
export type PushListStatus = "idle" | "loading" | "error" | "ready";

export interface NotifyDialogBodyProps {
  phase: PushPhase;
  listStatus: PushListStatus;
  onRetryList: () => void;
  isTeam: boolean;
  players: readonly PushPlayerOption[];
  teams: readonly PushTeamOption[];
  /** What the device follows on the server. */
  saved: readonly PushFollowTargetView[];
  /** The draft (useFollowSelection). */
  selected: readonly PushFollowTargetView[];
  query: string;
  refused: boolean;
  busy: boolean;
  onQueryChange: (query: string) => void;
  onToggle: (target: PushFollowTargetView) => void;
  onSave: () => void;
  onStopAll: () => void;
}

export function NotifyDialog({
  open,
  onOpenChange,
  ...body
}: NotifyDialogBodyProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("publicPush");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="notify-dialog">
        <DialogHeader>
          <DialogTitle>{t("dialogTitle")}</DialogTitle>
          <DialogDescription>{t("dialogDescription")}</DialogDescription>
        </DialogHeader>
        <NotifyDialogBody {...body} />
      </DialogContent>
    </Dialog>
  );
}

export function NotifyDialogBody(props: NotifyDialogBodyProps) {
  const { phase } = props;
  if (phase === "checking") return <CheckingBody />;
  if (phase === "error") return <WorkerErrorBody />;
  if (phase === "unsupported") return <UnsupportedBody />;
  if (phase === "ios-needs-install") return <IosInstallBody />;
  if (phase === "denied") return <DeniedBody />;
  if (canPick(phase)) {
    if (props.listStatus === "error") return <ListErrorBody onRetry={props.onRetryList} />;
    if (props.listStatus !== "ready") return <ListLoadingBody />;
    return <FollowPicker {...props} />;
  }
  return null;
}

function ListLoadingBody() {
  const t = useTranslations("publicPush");
  return (
    <p role="status" data-testid="notify-list-loading" className="text-sm text-muted-foreground">
      {t("listLoading")}
    </p>
  );
}

function ListErrorBody({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("publicPush");
  return (
    <div className="space-y-3 text-sm">
      <p role="alert" data-testid="notify-list-error">
        {t("listError")}
      </p>
      <Button type="button" variant="outline" onClick={onRetry} data-testid="notify-list-retry">
        {t("listRetry")}
      </Button>
    </div>
  );
}

function CheckingBody() {
  const t = useTranslations("publicPush");
  return (
    <p role="status" data-testid="notify-state-checking" className="text-sm text-muted-foreground">
      {t("checking")}
    </p>
  );
}

function WorkerErrorBody() {
  const t = useTranslations("publicPush");
  return (
    <div role="alert" data-testid="notify-state-error" className="space-y-2 text-sm">
      <p className="font-medium">{t("error.title")}</p>
      <p>{t("error.body")}</p>
    </div>
  );
}

function UnsupportedBody() {
  const t = useTranslations("publicPush");
  return (
    <div data-testid="notify-state-unsupported" className="space-y-2 text-sm">
      <p className="font-medium">{t("unsupported.title")}</p>
      <p>{t("unsupported.body")}</p>
    </div>
  );
}

function IosInstallBody() {
  const t = useTranslations("publicPush");
  return (
    <div data-testid="notify-state-ios" className="space-y-3 text-sm">
      <p>{t("ios.intro")}</p>
      <ol className="list-decimal space-y-2 ps-5">
        <li>{t("ios.step1")}</li>
        <li>{t("ios.step2")}</li>
        <li>{t("ios.step3")}</li>
      </ol>
      <p className="text-muted-foreground">{t("ios.note")}</p>
    </div>
  );
}

function DeniedBody() {
  const t = useTranslations("publicPush");
  return (
    <div data-testid="notify-state-denied" className="space-y-3 text-sm">
      <p className="font-medium">{t("denied.title")}</p>
      <p>{t("denied.body")}</p>
      <ul className="list-disc space-y-1 ps-5">
        <li>{t("denied.android")}</li>
        <li>{t("denied.desktop")}</li>
        <li>{t("denied.iphone")}</li>
      </ul>
      <p>{t("denied.reload")}</p>
    </div>
  );
}

function targetLabel(target: PushFollowTargetView, wholeTournament: string): string {
  return "name" in target ? target.name : wholeTournament;
}

function FollowPicker({
  isTeam,
  players,
  teams,
  saved,
  selected,
  query,
  refused,
  busy,
  onQueryChange,
  onToggle,
  onSave,
  onStopAll,
}: NotifyDialogBodyProps) {
  const t = useTranslations("publicPush");
  const ids = useId();
  const max = MAX_PUSH_FOLLOW_TARGETS;
  const full = isLimitReached(selected);
  const { shown, hidden, total } = filterPlayers(players, query);
  const needle = query.trim().toLowerCase();
  const shownTeams = needle ? teams.filter((team) => team.name.toLowerCase().includes(needle)) : teams;
  const dirty = !sameTargets(saved, selected);
  const wholeTournament = hasTarget(selected, { tournament: true });

  return (
    <div className="space-y-4 text-sm" data-testid="notify-picker">
      <p className="text-muted-foreground">{t("perDevice")}</p>

      <section aria-labelledby={`${ids}-selection`} className="space-y-2">
        <h3 id={`${ids}-selection`} className="font-medium">
          {t("selectionHeading")}
        </h3>
        {selected.length === 0 ? (
          <p className="text-muted-foreground">{t("selectionEmpty")}</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5" data-testid="notify-chips">
            {selected.map((target) => {
              const label = targetLabel(target, t("wholeTournament"));
              return (
                <li key={"playerId" in target ? target.playerId : "teamId" in target ? target.teamId : "all"}>
                  <button
                    type="button"
                    onClick={() => onToggle(target)}
                    aria-label={t("removeChip", { name: label })}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-foreground hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span>{label}</span>
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p role="status" aria-live="polite" data-testid="notify-counter" className={full ? "font-medium" : "text-muted-foreground"}>
          {t("counter", { count: selected.length, max })}
          {(full || refused) && <> {t("limitReached", { max })}</>}
        </p>
      </section>

      <div className="flex items-start gap-2">
        <Checkbox
          id={`${ids}-all`}
          checked={wholeTournament}
          disabled={!wholeTournament && full}
          onCheckedChange={() => onToggle({ tournament: true })}
          aria-labelledby={`${ids}-all-label`}
          aria-describedby={`${ids}-all-hint`}
          data-testid="notify-whole-tournament"
        />
        <label htmlFor={`${ids}-all`} className="space-y-0.5">
          <span id={`${ids}-all-label`} className="block font-medium">
            {t("wholeTournament")}
          </span>
          <span id={`${ids}-all-hint`} className="block text-muted-foreground">
            {t("wholeTournamentHint")}
          </span>
        </label>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${ids}-search`}>{isTeam ? t("searchLabelTeam") : t("searchLabel")}</Label>
        <Input
          id={`${ids}-search`}
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t("searchPlaceholder")}
          autoComplete="off"
          data-testid="notify-search"
        />
      </div>

      {isTeam && (
        <fieldset className="space-y-1.5">
          <legend className="mb-1 font-medium">{t("teamsHeading")}</legend>
          {shownTeams.length === 0 ? (
            <p className="text-muted-foreground">{t("noTeamMatch")}</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto" data-testid="notify-teams">
              {shownTeams.map((team) => {
                const checked = hasTarget(selected, { teamId: team.id });
                const id = `${ids}-t-${team.id}`;
                return (
                  <li key={team.id} className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      checked={checked}
                      disabled={!checked && full}
                      onCheckedChange={() => onToggle({ teamId: team.id, name: team.name })}
                      aria-labelledby={`${id}-label`}
                    />
                    <label htmlFor={id} id={`${id}-label`} className="min-w-0 flex-1 truncate">
                      {team.name}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </fieldset>
      )}

      <fieldset className="space-y-1.5">
        <legend className="mb-1 font-medium">{t("playersHeading")}</legend>
        {total === 0 ? (
          <p className="text-muted-foreground">{t("noMatch")}</p>
        ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto" data-testid="notify-players">
            {shown.map((player) => {
              const checked = hasTarget(selected, { playerId: player.id });
              const id = `${ids}-p-${player.id}`;
              return (
                <li key={player.id} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={!checked && full}
                    onCheckedChange={() => onToggle({ playerId: player.id, name: player.name })}
                    aria-labelledby={`${id}-label`}
                    data-testid="notify-player-checkbox"
                  />
                  <label htmlFor={id} className="flex min-w-0 flex-1 items-baseline gap-2">
                    <span id={`${id}-label`} className="truncate">
                      {player.name}
                    </span>
                    {(player.startingRank != null && player.startingRank > 0) || player.teamName ? (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {player.startingRank != null && player.startingRank > 0 && t("startingRank", { rank: player.startingRank })}
                        {player.startingRank != null && player.startingRank > 0 && player.teamName ? " · " : ""}
                        {player.teamName}
                      </span>
                    ) : null}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {hidden > 0 && (
          <p className="text-muted-foreground" data-testid="notify-more-matches">
            {t("moreMatches", { count: hidden })}
          </p>
        )}
      </fieldset>

      <DialogFooter>
        {saved.length > 0 && (
          <Button type="button" variant="outline" onClick={onStopAll} disabled={busy} data-testid="notify-stop-all">
            {t("stopAll")}
          </Button>
        )}
        <Button
          type="button"
          onClick={onSave}
          disabled={busy || !dirty || selected.length === 0}
          data-testid="notify-save"
        >
          {busy ? t("saving") : t("save")}
        </Button>
      </DialogFooter>
    </div>
  );
}
