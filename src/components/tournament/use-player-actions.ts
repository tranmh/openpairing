"use client";

import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { SortingState, VisibilityState, RowSelectionState } from "@tanstack/react-table";
import { filterListsByType } from "@/lib/rating-lists/filter-by-type";
import {
  buildUpdateRatingsToastDescription,
  matchFieldForRatingListType,
} from "@/lib/rating-lists/update-ratings-toast";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf, workaroundDispatcher, type BlockPayload } from "@/components/blocks/blocks-logic";
import { buildAddedKeys } from "./player-added-keys";
import { getDefaultColumnVisibility } from "./player-table-columns";
import { browserStorage, readStoredVisibility, writeStoredVisibility } from "./player-column-visibility";
import { skippedReinstateList } from "./player-table-logic";
import { createResortActions, type ResortResult } from "./resort-actions";
import type { SubgroupRow } from "./subgroup-manager";
import {
  assignPlayerSubgroup,
  autoAssignGroups,
  deleteAllPlayers,
  deletePlayer,
  fetchPlayers,
  fetchRatingLists,
  resetRatingSnapshot,
  setAllPlayersActive,
  setPlayerActive,
  setPlayerGroup,
  updateRatingsFromList,
} from "./player-table-api";
import type { BulkConfirmKind, Player, RatingListOption } from "./player-table-types";

/**
 * State and action handlers of the players-page table (PlayerTable).
 *
 * Every useState, the rating-lists effect and the two memos, then the
 * handlers; requests go through player-table-api.ts. The handlers are plain
 * functions recreated on every render (no useCallback), and the columns memo
 * in PlayerTable captures the ones of the render that last rebuilt it.
 */
export function usePlayerActions({
  tournamentId,
  initialPlayers,
  initialSubgroups,
  hasAgeClasses = false,
  rrMode,
  hasRounds,
  fideRatingType,
  readOnly,
}: {
  tournamentId: string;
  initialPlayers: Player[];
  initialSubgroups: SubgroupRow[];
  /** The tournament has age classes: the age-class column is shown by default. */
  hasAgeClasses?: boolean;
  rrMode: string;
  hasRounds: boolean;
  fideRatingType: string | undefined;
  readOnly: boolean;
}) {
  const t = useTranslations("player");
  const [players, setPlayers] = useState<Player[]>(initialPlayers);
  const [subgroups, setSubgroups] = useState<SubgroupRow[]>(initialSubgroups);
  const [subgroupDialogOpen, setSubgroupDialogOpen] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  // The defaults of this table; the arbiter's own choices are kept per
  // tournament in localStorage (player-column-visibility.ts) and laid over
  // them after mount (the server render has no storage).
  const [defaultVisibility] = useState<VisibilityState>(() => ({
    ...getDefaultColumnVisibility(rrMode),
    // Subgroup column: only meaningful once groups exist (SWISS-only column).
    subgroup: initialSubgroups.length > 0,
    // Age-class column: shown once the tournament has age classes.
    ageClass: hasAgeClasses,
  }));
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(defaultVisibility);
  const [storedVisibilityLoaded, setStoredVisibilityLoaded] = useState(false);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [filterValue, setFilterValue] = useState<string>("all");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [resorting, setResorting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [resortDialogOpen, setResortDialogOpen] = useState(false);
  // Resort body held while the FIDE-mode break-glass dialog is open.
  const [fideLockedResort, setFideLockedResort] = useState<Record<string, unknown> | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<BulkConfirmKind | null>(null);
  const [bulkPending, setBulkPending] = useState(false);
  const [ratingLists, setRatingLists] = useState<RatingListOption[]>([]);
  const [showAllRatingLists, setShowAllRatingLists] = useState(false);
  // Explained blocks of the players page (docs/plans/arbiter-flexibility.md,
  // Phase 4), shown in one BlockedActionDialog (player-table-dialogs.tsx).
  const blocked = useBlockedAction();
  // The player whose deletion was refused (DELETE_PLAYER_WITH_GAMES): the
  // dialog's "withdraw instead" acts on them.
  const [blockedPlayerId, setBlockedPlayerId] = useState<string | null>(null);
  const visibleRatingLists = useMemo(
    () => filterListsByType(ratingLists, fideRatingType, showAllRatingLists),
    [ratingLists, fideRatingType, showAllRatingLists],
  );

  useEffect(() => {
    // Rating lists only power the (hidden) update-ratings dropdown.
    if (readOnly) return;
    // nonEmpty=1: half-imported ghost lists (playerCount=0) would render as
    // indistinguishable duplicate entries here.
    fetchRatingLists()
      .then((res) => res.ok ? res.data : [])
      .then(setRatingLists)
      .catch(() => {});
  }, [readOnly]);

  useEffect(() => {
    const stored = readStoredVisibility(browserStorage(), tournamentId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of localStorage after hydration (the server render has no storage)
    if (Object.keys(stored).length > 0) setColumnVisibility((v) => ({ ...v, ...stored }));
    setStoredVisibilityLoaded(true);
  }, [tournamentId]);

  useEffect(() => {
    // Not before the stored choices were read: the defaults must not overwrite them.
    if (!storedVisibilityLoaded) return;
    writeStoredVisibility(browserStorage(), tournamentId, columnVisibility, defaultVisibility);
  }, [columnVisibility, storedVisibilityLoaded, tournamentId, defaultVisibility]);

  // Identifiers of players already in this tournament — used by the search
  // modal to grey out rating-list entries that have already been added. The
  // player currently being EDITED is excluded: while linking them to the
  // rating database, their own (correct) row must stay selectable.
  const addedKeys = useMemo(
    () => buildAddedKeys(players, editingPlayer?.id),
    [players, editingPlayer],
  );

  // The page's server-rendered counts ("14 active / 14 total", the hero's
  // player count) follow every change of the list (altbach-day FINDING-42).
  const router = useRouter();

  async function refreshPlayers() {
    const res = await fetchPlayers(tournamentId);
    if (res.ok) {
      setPlayers(res.data);
      router.refresh();
    } else {
      console.error("Failed to refresh players:", res.status);
    }
  }

  async function handleDelete(playerId: string) {
    setDeleteError(null);
    const res = await deletePlayer(tournamentId, playerId);
    if (res.ok) {
      refreshPlayers();
    } else {
      // A player with games is never deleted: the explained block, whose
      // way out is withdrawing them (a late entrant without games is deleted).
      const block = res.status === 409 ? blockOf(res.body) : null;
      if (block) {
        presentBlock(block, playerId);
        return;
      }
      setDeleteError(res.error || "Failed to delete player");
    }
  }

  async function handleToggleActive(player: Player) {
    const newActive = !player.active;
    // Reinstating someone a move made active in another tournament of the
    // event is the explained PLAYER_ACTIVE_ELSEWHERE: the dialog accepts it
    // (resent with the acknowledgement) or links to the other tournament.
    await blocked.run(
      (acks) => setPlayerActive(tournamentId, player.id, newActive, { acknowledge: acks }),
      {
        onSuccess: (data) => {
          toast.success(
            newActive
              ? t("playerReactivated", { name: player.name })
              : t("playerWithdrawn", { name: player.name })
          );
          // Reinstated while a Swiss round is paired without them: the
          // explained notice (REINSTATED_OPEN_ROUND) — pair by hand or a bye.
          if (newActive && data?.notice) toast.warning(data.notice.reason, { duration: 15000 });
          refreshPlayers();
        },
        onError: (res) => {
          toast.error(res.error || "Failed to update player");
        },
      },
    );
  }

  async function handleAssignSubgroup(player: Player, subgroupId: string | null) {
    const res = await assignPlayerSubgroup(tournamentId, player.id, subgroupId);
    if (res.ok) {
      setPlayers((prev) =>
        prev.map((p) => (p.id === player.id ? { ...p, subgroupId } : p))
      );
      // Keep the manager's member lists in sync without a refetch.
      setSubgroups((prev) =>
        prev.map((sg) => {
          const without = sg.players.filter((m) => m.id !== player.id);
          return sg.id === subgroupId
            ? {
                ...sg,
                players: [
                  ...without,
                  { id: player.id, name: player.name, startingRank: player.startingRank },
                ],
              }
            : { ...sg, players: without };
        })
      );
    } else {
      toast.error(res.error || t("bulkUpdateFailed"));
    }
  }

  async function handleBulkActive(active: boolean) {
    setBulkPending(true);
    try {
      const res = await setAllPlayersActive(tournamentId, active);
      if (res.ok) {
        const { count } = res.data;
        // Players a move made active in another tournament of the event stay
        // withdrawn here; the toast names them.
        const skipped = skippedReinstateList(res.data.skipped);
        toast.success(
          active
            ? t("playersActivated", { count })
            : t("playersDeactivated", { count }),
          skipped
            ? { description: t("activateAllSkipped", { count: res.data.skipped!.length, names: skipped }) }
            : undefined,
        );
        // Reinstated while a Swiss round is paired without them: the notice
        // names them (REINSTATED_OPEN_ROUND_SEVERAL, F-A3) — pair by hand or a bye.
        if (active && res.data.notice) toast.warning(res.data.notice.reason, { duration: 15000 });
        refreshPlayers();
      } else {
        toast.error(res.error || t("bulkUpdateFailed"));
      }
    } finally {
      setBulkPending(false);
      setBulkConfirm(null);
    }
  }

  async function handleBulkDelete() {
    setBulkPending(true);
    try {
      const res = await deleteAllPlayers(tournamentId);
      if (res.ok) {
        const { count } = res.data;
        toast.success(t("playersDeleted", { count }));
        refreshPlayers();
      } else {
        // Games exist: DELETE_ALL_PLAYERS_WITH_GAMES, withdraw everyone instead.
        const block = res.status === 409 ? blockOf(res.body) : null;
        if (block) presentBlock(block);
        else toast.error(res.error || t("bulkUpdateFailed"));
      }
    } finally {
      setBulkPending(false);
      setBulkConfirm(null);
    }
  }

  async function handleResetSnapshot() {
    const res = await resetRatingSnapshot(tournamentId);
    if (res.ok) {
      toast.success(t("resetSnapshotSuccess"));
      refreshPlayers();
    } else {
      toast.error(res.error || t("resetSnapshotFailed"));
    }
  }

  // Pre-R1 re-sort (toolbar button and the notice's inline action). Goes
  // through the shared resort actions: success toast, error toast, FIDE
  // break-glass — never silent. Hoisted function, resortActions is defined
  // below and only read when this runs.
  async function handleResortPreRounds() {
    await runResort(() => resortActions.post({}));
  }

  // Every resort request goes through createResortActions: success updates
  // the list, errors toast, and a 409 FIDE_MODE_LOCKED (random draw / re-rank
  // after round 1 under FIDE mode) opens the break-glass dialog, whose
  // confirm re-sends the same body with breakGlass: true.
  const resortActions = createResortActions({
    tournamentId,
    // eslint-disable-next-line client-api/no-raw-fetch -- default of the injected fetch seam of createResortActions
    fetch: (...a) => fetch(...a),
    onPlayers: (updated) => setPlayers(updated as Player[]),
    onSuccess: () => toast.success(t("resortSuccess")),
    onError: (message) => toast.error(message || t("resortFailed")),
    onFideLocked: (body) => setFideLockedResort(body),
    onBlocked: (block) => presentBlock(block),
  });

  async function runResort(
    send: () => Promise<ResortResult>,
  ): Promise<ResortResult> {
    setResorting(true);
    try {
      return await send();
    } finally {
      setResorting(false);
    }
  }

  async function handleRandomizeConfirmed() {
    await runResort(() => resortActions.post({ mode: "RANDOM" }));
  }

  async function handleResortConfirmed(confirmSlug: string) {
    const result = await runResort(() => resortActions.post({ confirmSlug }));
    // FIDE lock / explained block: report "handled" so the slug-confirm
    // dialog closes — the break-glass or blocked dialog takes over instead of
    // stacking on top of it (and the slug dialog is not left open after a
    // successful break-glass re-send).
    if (result.kind === "ok" || result.kind === "fideLocked" || result.kind === "blocked") {
      return { ok: true as const };
    }
    return { ok: false as const, error: result.error };
  }

  // A refused action whose block names its reason and ways out. None of the
  // blocks presented here can be accepted, so there is nothing to resend (the
  // acceptable PLAYER_ACTIVE_ELSEWHERE goes through `blocked.run`, above).
  // `playerId`: the player a refused single delete was about.
  function presentBlock(block: BlockPayload, playerId: string | null = null) {
    setBlockedPlayerId(playerId);
    blocked.present({ block, sent: [], retry: async () => {} });
  }

  // The block's action workarounds this page performs (links need none):
  // "withdraw instead" of deleting — PATCH active: false, games kept.
  const { actionIds: blockActionIds, onWorkaround: handleBlockWorkaround } = workaroundDispatcher({
    withdrawPlayer: () => {
      blocked.dismiss();
      const target = players.find((p) => p.id === blockedPlayerId);
      if (target?.active) void handleToggleActive(target);
    },
    withdrawAllPlayers: () => {
      blocked.dismiss();
      void handleBulkActive(false);
    },
  });

  function handleEdit(player: Player) {
    setEditingPlayer(player);
    setSheetOpen(true);
  }

  function handleAdd() {
    setEditingPlayer(null);
    setSheetOpen(true);
  }

  async function handleUpdateRatings(ratingListId: string) {
    setUpdating(true);
    try {
      const res = await updateRatingsFromList(tournamentId, ratingListId);
      if (res.ok) {
        // 6-field breakdown: total / matched / unmatched / notFoundInList /
        // unchanged / updated. The headline counts against `matched` (the
        // players that even had the right ID on file) — "0 of 40" when only
        // two players carry a DWZ number reads as a failure; the skipped
        // ones are explained in the description instead.
        const { updated, matched, unmatched, notFoundInList } = res.data;
        const listType = ratingLists.find((l) => l.id === ratingListId)?.type;
        const field =
          matchFieldForRatingListType(listType) === "nationalId"
            ? t("nationalId")
            : t("fideId");
        const description = buildUpdateRatingsToastDescription(
          { unmatched, notFoundInList, updated },
          {
            hasRounds,
            messages: {
              unmatchedNote: (count) =>
                t("updateRatingsUnmatchedNote", { count, field }),
              notFoundNote: (count) =>
                t("updateRatingsNotFoundNote", { count, field }),
              auditNote: () => t("updatedRatingsAuditNote"),
            },
          },
        );
        toast.success(
          t("updatedRatings", { updated, total: matched }),
          description ? { description } : undefined,
        );
        refreshPlayers();
      } else {
        toast.error(res.error || t("failedUpdateRatings"));
      }
    } finally {
      setUpdating(false);
    }
  }

  // Scheveningen group chip in the group column: toggles A/B, silent on failure.
  async function handleSetGroup(playerId: string, newGroup: string) {
    const res = await setPlayerGroup(tournamentId, playerId, newGroup);
    if (res.ok) {
      setPlayers((prev) =>
        prev.map((p) =>
          p.id === playerId ? { ...p, group: newGroup } : p
        )
      );
    }
  }

  // Scheveningen "auto-assign groups" toolbar button: reloads on success;
  // a paired schedule is the explained SCHEVENINGEN_GROUPS_SCHEDULE_BOUND
  // (the button is disabled then, a stale page still gets the block), any
  // other refusal its message.
  async function handleAutoAssignGroups() {
    const res = await autoAssignGroups(tournamentId);
    if (res.ok) {
      window.location.reload();
      return;
    }
    const block = res.status === 409 ? blockOf(res.body) : null;
    if (block) {
      presentBlock(block);
      return;
    }
    toast.error(res.error || t("autoAssignGroupsFailed"));
  }

  return {
    players,
    subgroups,
    setSubgroups,
    subgroupDialogOpen,
    setSubgroupDialogOpen,
    sorting,
    setSorting,
    globalFilter,
    setGlobalFilter,
    columnVisibility,
    setColumnVisibility,
    rowSelection,
    setRowSelection,
    moveDialogOpen,
    setMoveDialogOpen,
    filterValue,
    setFilterValue,
    sheetOpen,
    setSheetOpen,
    editingPlayer,
    resorting,
    deleteError,
    updating,
    importDialogOpen,
    setImportDialogOpen,
    resortDialogOpen,
    setResortDialogOpen,
    fideLockedResort,
    setFideLockedResort,
    bulkConfirm,
    setBulkConfirm,
    bulkPending,
    ratingLists,
    showAllRatingLists,
    setShowAllRatingLists,
    visibleRatingLists,
    addedKeys,
    refreshPlayers,
    handleDelete,
    handleToggleActive,
    handleAssignSubgroup,
    handleBulkActive,
    handleBulkDelete,
    handleResetSnapshot,
    handleResortPreRounds,
    resortActions,
    runResort,
    handleRandomizeConfirmed,
    handleResortConfirmed,
    handleEdit,
    handleAdd,
    handleUpdateRatings,
    handleSetGroup,
    handleAutoAssignGroups,
    blocked,
    blockActionIds,
    handleBlockWorkaround,
  };
}

export type PlayerActions = ReturnType<typeof usePlayerActions>;
