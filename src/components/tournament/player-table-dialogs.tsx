"use client";

import { useTranslations } from "next-intl";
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
import { isSystem } from "@/lib/tournament-types";
import { PlayerForm } from "./player-form";
import { PlayerImportDialog } from "./player-import-dialog";
import { PlayerMoveDialog, type MoveTarget } from "./player-move-dialog";
import { ResortStartingRankDialog } from "./resort-starting-rank-dialog";
import { FideModeBreakGlassDialog } from "./fide-mode-break-glass-dialog";
import { SubgroupManager } from "./subgroup-manager";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import type { PlayerActions } from "./use-player-actions";

/**
 * The dialogs mounted by PlayerTable: player form sheet, import, Swiss
 * subgroup manager, move, FIDE-mode break-glass, mid-tournament resort and
 * the bulk activate / deactivate / delete confirmation, mounted at the end of
 * PlayerTable's markup; the fragment keeps them direct children of the
 * table's wrapper.
 */
export function PlayerTableDialogs({
  actions,
  tournamentId,
  tournamentType,
  isSchoolTournament,
  publicSlug,
  hasRounds,
  fideRatingType,
  readOnly,
  moveTargets,
  pairingEngine,
  fideModeActive,
  canMove,
  selectedIds,
}: {
  actions: PlayerActions;
  tournamentId: string;
  tournamentType: string | undefined;
  isSchoolTournament: boolean;
  publicSlug: string | undefined;
  hasRounds: boolean;
  fideRatingType: string | undefined;
  readOnly: boolean;
  moveTargets: MoveTarget[];
  pairingEngine: string | undefined;
  fideModeActive: boolean;
  canMove: boolean;
  selectedIds: string[];
}) {
  const t = useTranslations("player");
  const tc = useTranslations("common");
  const tFide = useTranslations("fideMode");
  const {
    players,
    sheetOpen,
    setSheetOpen,
    editingPlayer,
    refreshPlayers,
    addedKeys,
    importDialogOpen,
    setImportDialogOpen,
    subgroupDialogOpen,
    setSubgroupDialogOpen,
    setSubgroups,
    setColumnVisibility,
    moveDialogOpen,
    setMoveDialogOpen,
    setRowSelection,
    fideLockedResort,
    setFideLockedResort,
    runResort,
    resortActions,
    resortDialogOpen,
    setResortDialogOpen,
    handleResortConfirmed,
    bulkConfirm,
    bulkPending,
    setBulkConfirm,
    handleBulkDelete,
    handleBulkActive,
    blocked,
    blockActionIds,
    handleBlockWorkaround,
  } = actions;

  return (
    <>
      {/* Explained blocks (docs/plans/arbiter-flexibility.md): why an action
          was refused and the ways out. */}
      {!readOnly && (
        <BlockedActionDialog
          block={blocked.offer?.block ?? null}
          working={blocked.working}
          onAccept={() => void blocked.accept()}
          onCancel={blocked.dismiss}
          onWorkaround={handleBlockWorkaround}
          actionIds={blockActionIds}
        />
      )}

      {/* Player Form Sheet */}
      {!readOnly && (
        <PlayerForm
          tournamentId={tournamentId}
          tournamentType={tournamentType}
          isSchoolTournament={isSchoolTournament}
          open={sheetOpen}
          onOpenChange={setSheetOpen}
          editingPlayer={editingPlayer}
          onSaved={refreshPlayers}
          addedKeys={addedKeys}
          hasRounds={hasRounds}
          fideRatingType={fideRatingType}
        />
      )}

      {!readOnly && (
        <PlayerImportDialog
          tournamentId={tournamentId}
          open={importDialogOpen}
          onOpenChange={setImportDialogOpen}
          onImported={refreshPlayers}
        />
      )}

      {!readOnly && isSystem(tournamentType, "SWISS") && (
        <SubgroupManager
          tournamentId={tournamentId}
          players={players}
          open={subgroupDialogOpen}
          onOpenChange={setSubgroupDialogOpen}
          onSubgroupsChange={(rows) => {
            setSubgroups(rows);
            // Surface the column as soon as the first subgroup exists.
            setColumnVisibility((v) => ({ ...v, subgroup: rows.length > 0 }));
          }}
          onMembersChanged={refreshPlayers}
          pairingEngine={pairingEngine}
          fideModeActive={fideModeActive}
        />
      )}

      {canMove && (
        <PlayerMoveDialog
          tournamentId={tournamentId}
          moveTargets={moveTargets}
          playerIds={selectedIds}
          open={moveDialogOpen}
          onOpenChange={setMoveDialogOpen}
          onMoved={() => {
            setRowSelection({});
            refreshPlayers();
          }}
        />
      )}

      {!readOnly && (
        <FideModeBreakGlassDialog
          open={fideLockedResort !== null}
          onOpenChange={(open) => {
            if (!open) setFideLockedResort(null);
          }}
          actionDescription={tFide("blockedStartingRankChange")}
          onConfirm={() => {
            const body = fideLockedResort;
            setFideLockedResort(null);
            if (body) void runResort(() => resortActions.confirmBreakGlass(body));
          }}
        />
      )}

      {!readOnly && hasRounds && publicSlug && (
        <ResortStartingRankDialog
          open={resortDialogOpen}
          onOpenChange={setResortDialogOpen}
          publicSlug={publicSlug}
          tournamentType={tournamentType}
          onConfirm={handleResortConfirmed}
        />
      )}

      {!readOnly && (
        <AlertDialog
          open={bulkConfirm !== null}
          onOpenChange={(open) => {
            if (!open && !bulkPending) setBulkConfirm(null);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {bulkConfirm === "delete"
                  ? t("deleteAllConfirmTitle")
                  : bulkConfirm === "activate"
                    ? t("activateAllConfirmTitle")
                    : t("deactivateAllConfirmTitle")}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {bulkConfirm === "delete"
                  ? t("deleteAllConfirmDesc", { count: players.length })
                  : bulkConfirm === "activate"
                    ? t("activateAllConfirmDesc", { count: players.length })
                    : t("deactivateAllConfirmDesc", { count: players.length })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={bulkPending}>
                {tc("cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={bulkPending}
                variant={bulkConfirm === "delete" ? "destructive" : "default"}
                onClick={(e) => {
                  e.preventDefault();
                  if (bulkConfirm === "delete") {
                    handleBulkDelete();
                  } else {
                    handleBulkActive(bulkConfirm === "activate");
                  }
                }}
              >
                {bulkConfirm === "delete"
                  ? t("deleteAll")
                  : bulkConfirm === "activate"
                    ? t("activateAll")
                    : t("deactivateAll")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
