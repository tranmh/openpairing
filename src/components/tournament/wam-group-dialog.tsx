"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { RefreshCw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { detectClubConflicts, drawGroups, groupIndexByRating, type GroupAssignment } from "@/lib/wam/group-assignment";
import { groupWamPlayers } from "@/lib/wam/group-order";
import { WAM_GROUP_SIZE } from "@/lib/wam/group-size-solver";
import type { WamDrawPlayer } from "@/lib/wam/load-draw";
import { WAM_MAX_BOOST, type WamGroupMethod } from "@/lib/validations/wam";
import { apiFetch } from "@/lib/client/api-fetch";

/** Groups to compare: who sits with whom under which name. */
const groupsText = (groups: readonly GroupAssignment[]) =>
  JSON.stringify(groups.filter((g) => g.playerIds.length > 0).map((g) => [g.groupName, [...g.playerIds].sort()]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

/**
 * The group draw of a WAM: group size, method and rating boosts on top, the
 * groups below. Every player can be moved to another group; what is saved is
 * what the preview shows. Redrawing drops the moves made by hand, so a boost
 * only redraws by itself while there are none. Groups saved before are replaced
 * only after a confirmation. `started`: the groups are fixed. `prominent`: the
 * main action of its page (the player list).
 */
export function WamGroupDialog({ tournamentId, playerCount, started = false, prominent = false }: { tournamentId: string; playerCount: number; started?: boolean; prominent?: boolean }) {
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [players, setPlayers] = useState<WamDrawPlayer[]>([]);
  const [method, setMethod] = useState<WamGroupMethod>("SEQUENTIAL");
  const [groupSize, setGroupSize] = useState<number>(WAM_GROUP_SIZE.default);
  const [sizeText, setSizeText] = useState("");
  const [groups, setGroups] = useState<GroupAssignment[]>([]);
  const [byHand, setByHand] = useState(false);
  /** The groups saved before, as text; null: none. */
  const [saved, setSaved] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (playerCount < 3) return null;
  const variant = prominent ? "default" : "outline";
  if (started) {
    return (
      <span title={tt("wamAssignLocked")}>
        <Button variant="outline" disabled aria-label={`${tt("wamAssignGroups")}: ${tt("wamAssignLocked")}`} data-testid="wam-assign-groups">
          <Users className="mr-2 h-4 w-4" />
          {tt("wamAssignGroups")}
        </Button>
      </span>
    );
  }

  function draw(list: WamDrawPlayer[], size: number, m: WamGroupMethod) {
    setGroups(list.length < 3 ? [] : drawGroups(list, size, m).groups);
    setByHand(false);
  }

  async function handleOpenChange(isOpen: boolean) {
    setOpen(isOpen);
    if (!isOpen) return;
    setError(null);
    setGroups([]);
    setConfirming(false);
    const res = await apiFetch<{ groupSize: number; players: WamDrawPlayer[] }>(`/api/tournaments/${tournamentId}/wam-groups`);
    if (!res.ok) {
      setError(res.error || tc("actionFailed"));
      return;
    }
    const { players: list, groupSize: size } = res.data;
    setPlayers(list);
    setGroupSize(size);
    setSizeText(String(size));
    const before = groupWamPlayers(list).map((g) => ({ groupName: g.label, playerIds: g.members.map((p) => p.id) }));
    setSaved(before.length > 0 ? groupsText(before) : null);
    if (list.length < 3) setError(tt("wamTooFewPlayers"));
    // Groups drawn before are shown as they are, to be changed.
    if (list.length >= 3 && list.every((p) => p.group)) {
      setGroups(before);
      setByHand(true);
    } else {
      draw(list, size, method);
    }
  }

  function changeSize(text: string) {
    setSizeText(text);
    const size = Number(text);
    if (!Number.isInteger(size) || size < WAM_GROUP_SIZE.min || size > WAM_GROUP_SIZE.max) return;
    setGroupSize(size);
    draw(players, size, method);
  }

  function changeBoost(id: string, value: number) {
    const boost = Number.isNaN(value) ? 0 : Math.max(-WAM_MAX_BOOST, Math.min(WAM_MAX_BOOST, Math.trunc(value)));
    if (players.find((p) => p.id === id)?.boost === boost) return;
    const list = players.map((p) => (p.id === id ? { ...p, boost } : p));
    setPlayers(list);
    if (!byHand) draw(list, groupSize, method);
  }

  function move(id: string, to: string) {
    setGroups((before) =>
      before.map((g) => ({
        ...g,
        playerIds: g.groupName === to ? [...g.playerIds.filter((p) => p !== id), id] : g.playerIds.filter((p) => p !== id),
      })),
    );
    setByHand(true);
  }

  async function save(replace = false) {
    if (!replace && saved !== null && groupsText(groups) !== saved) {
      setConfirming(true);
      return;
    }
    setSaving(true);
    setError(null);
    const res = await apiFetch(`/api/tournaments/${tournamentId}/wam-groups`, {
      method: "POST",
      body: {
        method,
        groupSize,
        boosts: Object.fromEntries(players.map((p) => [p.id, p.boost])),
        groups: groups.filter((g) => g.playerIds.length > 0),
      },
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error || tc("actionFailed"));
      return;
    }
    setOpen(false);
    router.refresh();
  }

  const methodItems = {
    SEQUENTIAL: tt("wamMethodSequential"),
    SERPENTINE: tt("wamMethodSerpentine"),
    RANDOM: tt("wamMethodRandom"),
  };
  const byId = new Map(players.map((p) => [p.id, p]));
  const home = method === "SEQUENTIAL" && groups.length > 0 ? groupIndexByRating(players, groupSize) : null;
  const conflicts = detectClubConflicts(groups, players);

  return (
    <AlertDialog open={open} onOpenChange={(o) => void handleOpenChange(o)}>
      <AlertDialogTrigger render={<Button variant={variant} data-testid="wam-assign-groups" />}>
        <Users className="mr-2 h-4 w-4" />
        {tt("wamAssignGroups")}
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto data-[size=default]:sm:max-w-3xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{tt("wamAssignGroupsTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{tt("wamAssignGroupsDescription")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="text-sm font-medium" htmlFor="wamGroupSize">{tt("wamGroupSize")}</label>
              <input
                id="wamGroupSize"
                type="number"
                min={WAM_GROUP_SIZE.min}
                max={WAM_GROUP_SIZE.max}
                value={sizeText}
                onChange={(e) => changeSize(e.target.value)}
                className="mt-1 block h-9 w-24 rounded-md border bg-background px-2 text-sm"
              />
            </div>
            <div className="min-w-56 flex-1">
              <label className="text-sm font-medium">{tt("wamMethod")}</label>
              <Select
                value={method}
                items={methodItems}
                onValueChange={(m) => {
                  if (!m) return;
                  setMethod(m as WamGroupMethod);
                  draw(players, groupSize, m as WamGroupMethod);
                }}
              >
                <SelectTrigger className="mt-1 w-full" aria-label={tt("wamMethod")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(methodItems).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" onClick={() => draw(players, groupSize, method)} disabled={players.length < 3}>
              <RefreshCw className="mr-2 h-4 w-4" />
              {tt("wamRedraw")}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{tt("wamBoostHint")}</p>

          {conflicts.length > 0 && (
            <div className="rounded-md border border-yellow-300 bg-yellow-50 p-3 text-sm" role="status">
              {conflicts.map((c) => (
                <p key={`${c.groupName}/${c.club}`} className="text-yellow-900">
                  {tt("wamClubConflict", { players: c.playerNames.join(", "), group: c.groupName })}
                </p>
              ))}
            </div>
          )}

          {groups.length > 0 && <p className="text-sm font-medium">{tt("wamGroupPreview", { count: groups.length })}</p>}
          {groups.map((g, index) => (
            <section key={g.groupName} data-testid="wam-group" className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">
                  {tp("group")} {g.groupName} ({g.playerIds.length})
                </h3>
                <span className="text-xs text-muted-foreground">{tt("wamBoost")} · {tp("group")}</span>
              </div>
              <ul className="mt-1 divide-y">
                {g.playerIds.map((id) => {
                  const p = byId.get(id);
                  if (!p) return null;
                  const from = home?.get(id);
                  return (
                    <li key={id} className="flex flex-wrap items-center gap-2 py-1.5">
                      <span className="min-w-40 flex-1">
                        {p.name} ({p.rating})
                        {p.club && <span className="text-muted-foreground"> · {p.club}</span>}
                        {from !== undefined && from !== index && (
                          <span data-testid="wam-moved" className="ml-2 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                            {from < index ? "↓" : "↑"} {tt("wamMovedFrom", { group: groups[from]?.groupName ?? from + 1 })}
                          </span>
                        )}
                      </span>
                      <input
                        key={p.boost}
                        type="number"
                        step={10}
                        min={-WAM_MAX_BOOST}
                        max={WAM_MAX_BOOST}
                        defaultValue={p.boost}
                        aria-label={`${tt("wamBoost")}: ${p.name}`}
                        title={tt("wamBoost")}
                        onBlur={(e) => changeBoost(id, e.target.valueAsNumber)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") changeBoost(id, e.currentTarget.valueAsNumber);
                        }}
                        className="h-8 w-20 rounded-md border bg-background px-2 text-right"
                      />
                      <select
                        value={g.groupName}
                        aria-label={`${tp("group")}: ${p.name}`}
                        onChange={(e) => move(id, e.target.value)}
                        className="h-8 rounded-md border bg-background px-2"
                      >
                        {groups.map((other) => (
                          <option key={other.groupName} value={other.groupName}>
                            {tp("group")} {other.groupName}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        </div>

        {confirming ? (
        <div role="alertdialog" aria-label={tt("wamOverwriteTitle")} className="rounded-md border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900" data-testid="wam-overwrite">
          <p className="font-medium">{tt("wamOverwriteTitle")}</p>
          <p className="mt-1">{tt("wamOverwriteText")}</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={saving}>{tc("cancel")}</Button>
            <Button onClick={() => void save(true)} disabled={saving} autoFocus>{saving ? tt("assigning") : tt("wamOverwrite")}</Button>
          </div>
        </div>
        ) : (
        <AlertDialogFooter>
          <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              void save();
            }}
            disabled={saving || groups.length === 0}
          >
            {saving ? tt("assigning") : tc("save")}
          </AlertDialogAction>
        </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
