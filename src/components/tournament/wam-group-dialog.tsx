"use client";

import { useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Users } from "lucide-react";
import { assignPlayersToGroups, detectClubConflicts } from "@/lib/wam/group-assignment";
import type { WamPlayer, GroupAssignment, ClubConflict } from "@/lib/wam/group-assignment";
import { apiFetch } from "@/lib/client/api-fetch";

interface WamGroupDialogProps {
  tournamentId: string;
  playerCount: number;
  defaultGroupSize: number;
}

interface PlayerData {
  id: string;
  name: string;
  ratingNational: number;
  club: string | null;
  active: boolean;
  pointsAdd: number | null;
}

export function WamGroupDialog({ tournamentId, playerCount, defaultGroupSize }: WamGroupDialogProps) {
  const tt = useTranslations("tournament");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const [method, setMethod] = useState<"SEQUENTIAL" | "SERPENTINE" | "RANDOM">("SERPENTINE");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  const [players, setPlayers] = useState<PlayerData[]>([]);
  const [preview, setPreview] = useState<{ groups: GroupAssignment[]; conflicts: ClubConflict[] } | null>(null);
  const router = useRouter();

  // boardCount defaults to 1 in schema; fall back to 4 for WAM
  const safeGroupSize = (defaultGroupSize === 4 || defaultGroupSize === 6) ? defaultGroupSize : 4;

  function toWamPlayers(data: PlayerData[]): WamPlayer[] {
    return data.filter((p) => p.active).map((p) => ({
      id: p.id,
      name: p.name,
      rating: p.ratingNational,
      club: p.club ?? "",
      jokerPoints: p.pointsAdd ?? 0,
    }));
  }

  const computePreview = useCallback((playerList: PlayerData[], m: "SEQUENTIAL" | "SERPENTINE" | "RANDOM") => {
    const wamPlayers = toWamPlayers(playerList);
    if (wamPlayers.length < 3) {
      setPreview(null);
      return;
    }
    try {
      const groups = assignPlayersToGroups(wamPlayers, safeGroupSize, m);
      const conflicts = detectClubConflicts(groups, wamPlayers);
      setPreview({ groups, conflicts });
    } catch {
      setPreview(null);
    }
  }, [safeGroupSize]);

  if (playerCount < 3) return null;

  async function fetchPlayers() {
    try {
      const res = await apiFetch<PlayerData[]>(`/api/tournaments/${tournamentId}/players`, {
        errorBody: "skip",
      });
      if (res.ok) {
        const data: PlayerData[] = res.data;
        setPlayers(data);
        computePreview(data, method);
      }
    } catch {
      // ignore fetch errors for preview
    }
  }

  function handleMethodChange(m: string | null) {
    if (!m) return;
    const val = m as "SEQUENTIAL" | "SERPENTINE" | "RANDOM";
    setMethod(val);
    if (players.length > 0) {
      computePreview(players, val);
    }
  }

  async function handleAssign() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ groups: GroupAssignment[]; conflicts?: ClubConflict[] }>(
        `/api/tournaments/${tournamentId}/wam-groups`,
        {
          method: "POST",
          body: { method },
          errorBody: "strict",
        },
      );
      if (res.ok) {
        const data = res.data;
        setPreview({ groups: data.groups, conflicts: data.conflicts ?? [] });
        setDone(true);
        router.refresh();
      } else {
        setError(res.error || tc("actionFailed"));
      }
    } catch {
      setError(tc("actionFailed"));
    } finally {
      setLoading(false);
    }
  }

  function handleOpenChange(isOpen: boolean) {
    setOpen(isOpen);
    if (isOpen) {
      setDone(false);
      setError(null);
      setPreview(null);
      fetchPlayers();
    }
  }

  const methodItems = {
    SERPENTINE: tt("wamMethodSerpentine"),
    SEQUENTIAL: tt("wamMethodSequential"),
    RANDOM: tt("wamMethodRandom"),
  };

  // Build a player name lookup for the preview
  const playerMap = new Map(players.map((p) => [p.id, p]));

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger
        render={<Button variant="outline" />}
      >
        <Users className="mr-2 h-4 w-4" />
        {tt("wamAssignGroups")}
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[80vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{tt("wamAssignGroupsTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {tt("wamAssignGroupsDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="py-4 space-y-4">
          <div>
            <label className="text-sm font-medium">{tt("wamMethod")}</label>
            <Select value={method} onValueChange={handleMethodChange} items={methodItems}>
              <SelectTrigger className="w-full mt-1" aria-label={tt("wamMethod")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SERPENTINE">{tt("wamMethodSerpentine")}</SelectItem>
                <SelectItem value="SEQUENTIAL">{tt("wamMethodSequential")}</SelectItem>
                <SelectItem value="RANDOM">{tt("wamMethodRandom")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {preview && (
            <div className="space-y-3">
              <p className="text-sm font-medium">{tt("wamGroupPreview", { count: preview.groups.length })}</p>
              {preview.groups.map((g) => (
                <div key={g.groupName} className="rounded-md border p-3 text-sm">
                  <p className="font-medium">{tp("group")} {g.groupName} ({g.playerIds.length})</p>
                  <div className="mt-1 space-y-0.5">
                    {g.playerIds.map((id) => {
                      const p = playerMap.get(id);
                      return p ? (
                        <p key={id} className="text-muted-foreground">
                          {p.name} ({p.ratingNational})
                        </p>
                      ) : null;
                    })}
                  </div>
                </div>
              ))}

              {preview.conflicts.length > 0 && (
                <div className="rounded-md border border-yellow-300 bg-yellow-50 p-3 text-sm">
                  {preview.conflicts.map((c, i) => (
                    <p key={i} className="text-yellow-800">
                      {tt("wamClubConflict", { players: c.playerNames.join(", "), group: c.groupName })}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{done ? tc("close") : tc("cancel")}</AlertDialogCancel>
          {!done && (
            <AlertDialogAction onClick={handleAssign} disabled={loading || !preview}>
              {loading ? tt("assigning") : tt("wamAssignGroups")}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
