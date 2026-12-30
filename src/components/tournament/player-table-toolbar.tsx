"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { Table } from "@tanstack/react-table";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { buildFilterOptions } from "@/lib/category/player-filter";
import { RATING_LIST_TYPE_LABELS } from "@/lib/rating-lists/constants";
import { Columns3, UserX, UserCheck, ListChecks, Search, ArrowRightLeft, Trash2 } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import { isSystem } from "@/lib/tournament-types";
import { canAutoAssignGroups } from "@/lib/tournament-settings/scheveningen-groups";
import type { Player } from "./player-table-types";
import type { PlayerActions } from "./use-player-actions";

/**
 * The players-page toolbar: search, column picker and category / group
 * filter (read affordances, always shown), then the mutating group (update
 * ratings, auto-assign groups, resort, randomize, subgroups, import, reset
 * snapshot, bulk actions, move, add) that a read-only viewer never gets.
 * State and handlers come from usePlayerActions.
 */
export function PlayerTableToolbar({
  actions,
  table,
  filterOptions,
  readOnly,
  hasRounds,
  rrMode,
  tournamentType,
  fideRatingType,
  criterionLabel,
  hasFrozenSnapshot,
  canMove,
  moveDisabledReason,
  selectedIds,
}: {
  actions: PlayerActions;
  table: Table<Player>;
  filterOptions: ReturnType<typeof buildFilterOptions>;
  readOnly: boolean;
  hasRounds: boolean;
  rrMode: string;
  tournamentType: string | undefined;
  fideRatingType: string | undefined;
  criterionLabel: string;
  hasFrozenSnapshot: boolean;
  canMove: boolean;
  moveDisabledReason: string | null;
  selectedIds: string[];
}) {
  const t = useTranslations("player");
  const tc = useTranslations("common");
  const th = useTranslations("arbiterHelp");
  const tApi = useTranslations("tournamentApi");
  const format = useFormat();
  const {
    players,
    globalFilter,
    setGlobalFilter,
    filterValue,
    setFilterValue,
    ratingLists,
    visibleRatingLists,
    updating,
    handleUpdateRatings,
    showAllRatingLists,
    setShowAllRatingLists,
    handleAutoAssignGroups,
    setResortDialogOpen,
    handleResortPreRounds,
    resorting,
    handleRandomizeConfirmed,
    setSubgroupDialogOpen,
    setImportDialogOpen,
    handleResetSnapshot,
    bulkPending,
    setBulkConfirm,
    setMoveDialogOpen,
    handleAdd,
  } = actions;

  return (
    <div className="bg-toolbar print:hidden" style={{ marginBottom: 0 }}>
      <div className="search">
        <Search className="ic h-4 w-4" />
        <input
          placeholder={t("searchPlaceholder")}
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
        />
      </div>
      <HelpHint text={th("players.search")} />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<button type="button" className="bg-btn ghost sm" title={th("players.columns")} />}
        >
          <Columns3 className="h-3.5 w-3.5" />
          {t("columns")}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {table
            .getAllColumns()
            .filter((col) => col.getCanHide())
            .map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                checked={column.getIsVisible()}
                onCheckedChange={(value) =>
                  column.toggleVisibility(!!value)
                }
              >
                {(column.columnDef.meta as { label?: string })?.label ?? column.id}
              </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Select
        value={filterValue}
        onValueChange={(v) => setFilterValue(v ?? "all")}
        items={Object.fromEntries([
          ["all", t("allGroups")],
          ...filterOptions.categories.map((c) => [`cat:${c.id}`, c.name]),
          ...filterOptions.groups.map((g) => [`grp:${g}`, g]),
          ["missing:dwz", t("missingDwz")],
          ["missing:elo", t("missingElo")],
        ])}
      >
        <SelectTrigger className="w-[140px]" data-testid="players-filter-trigger" title={th("players.groupFilter")}>
          <SelectValue placeholder={t("allGroups")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("allGroups")}</SelectItem>
          {filterOptions.categories.length > 0 && (
            <SelectGroup>
              <SelectLabel>{t("filterCategories")}</SelectLabel>
              {filterOptions.categories.map((c) => (
                <SelectItem key={c.id} value={`cat:${c.id}`}>{c.name}</SelectItem>
              ))}
            </SelectGroup>
          )}
          {filterOptions.groups.length > 0 && (
            <SelectGroup>
              <SelectLabel>{t("filterGroups")}</SelectLabel>
              {filterOptions.groups.map((g) => (
                <SelectItem key={g} value={`grp:${g}`}>{g}</SelectItem>
              ))}
            </SelectGroup>
          )}
          <SelectGroup>
            <SelectLabel>{t("filterMissingData")}</SelectLabel>
            <SelectItem value="missing:dwz">{t("missingDwz")}</SelectItem>
            <SelectItem value="missing:elo">{t("missingElo")}</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      {!readOnly && (
        <div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", gap: 8 }}>
          {ratingLists.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className="bg-btn ghost sm"
                    disabled={updating || players.length === 0}
                    title={th("players.updateRatings")}
                  />
                }
              >
                {updating ? tc("loading") : t("updateRatings")}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {visibleRatingLists.map((list) => (
                  <DropdownMenuItem
                    key={list.id}
                    onClick={() => handleUpdateRatings(list.id)}
                  >
                    {RATING_LIST_TYPE_LABELS[list.type] || list.type}
                    {list.validityPeriod
                      ? ` (${list.validityPeriod})`
                      : ` (${t("listImportedAt", { date: format.date(list.importedAt) })})`}
                  </DropdownMenuItem>
                ))}
                {fideRatingType && ratingLists.length > visibleRatingLists.length && (
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.preventDefault();
                      setShowAllRatingLists(true);
                    }}
                    style={{ fontStyle: "italic", color: "var(--bg-muted)" }}
                  >
                    {t("showAllRatingLists")}
                  </DropdownMenuItem>
                )}
                {fideRatingType && showAllRatingLists && (
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.preventDefault();
                      setShowAllRatingLists(false);
                    }}
                    style={{ fontStyle: "italic", color: "var(--bg-muted)" }}
                  >
                    {t("hideOtherRatingLists")}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {/* The server's own predicate: a Scheveningen round robin only. */}
          {canAutoAssignGroups({ type: tournamentType, rrMode }) && (
            <button
              type="button"
              className="bg-btn ghost sm"
              // A paired schedule keeps its groups (decision 2026-12-13):
              // the server refuses with SCHEVENINGEN_GROUPS_SCHEDULE_BOUND.
              disabled={hasRounds}
              title={hasRounds ? tApi("autoAssignGroupsScheduleBound") : th("players.autoAssignGroups")}
              onClick={handleAutoAssignGroups}
            >
              {t("autoAssignGroups")}
            </button>
          )}
          <button
            type="button"
            className="bg-btn ghost sm"
            title={th("players.resortStartingRank", { criterion: criterionLabel })}
            onClick={() => {
              if (hasRounds) {
                setResortDialogOpen(true);
              } else {
                handleResortPreRounds();
              }
            }}
            disabled={resorting || players.length === 0}
          >
            {resorting ? t("resorting") : t("resortStartingRank")}
          </button>
          {!hasRounds && (
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <button
                    type="button"
                    className="bg-btn ghost sm"
                    title={t("randomizeWarning")}
                    disabled={resorting || players.length === 0}
                  />
                }
              >
                {t("randomize")}
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("randomizeTitle")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    <span
                      role="alert"
                      style={{ color: "var(--bg-accent)", fontWeight: 600 }}
                    >
                      {t("randomizeWarning")}
                    </span>
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => handleRandomizeConfirmed()}>
                    {t("randomize")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          {isSystem(tournamentType, "SWISS") && (
            <button
              type="button"
              className="bg-btn ghost sm"
              title={th("players.subgroups")}
              data-testid="subgroups-button"
              onClick={() => setSubgroupDialogOpen(true)}
            >
              {t("subgroups")}
            </button>
          )}
          <button
            type="button"
            className="bg-btn ghost sm"
            title={th("players.import")}
            onClick={() => setImportDialogOpen(true)}
          >
            {t("importPlayers")}
          </button>
          {!hasRounds && hasFrozenSnapshot && (
            <AlertDialog>
              <AlertDialogTrigger
                render={<button type="button" className="bg-btn ghost sm" title={th("players.resetSnapshot")} />}
              >
                {t("resetSnapshot")}
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("resetSnapshotTitle")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("resetSnapshotDescription")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                  <AlertDialogAction onClick={handleResetSnapshot}>
                    {t("resetSnapshotConfirm")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  disabled={bulkPending || players.length === 0}
                  title={th("players.bulkActions")}
                />
              }
            >
              <ListChecks className="h-3.5 w-3.5" />
              {t("bulkActions")}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setBulkConfirm("deactivate")}>
                <UserX className="mr-2 h-3.5 w-3.5" style={{ color: "var(--bg-warn)" }} />
                {t("deactivateAll")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setBulkConfirm("activate")}>
                <UserCheck className="mr-2 h-3.5 w-3.5" style={{ color: "var(--bg-ok)" }} />
                {t("activateAll")}
              </DropdownMenuItem>
              {/* After the start too: games refuse it with an explained
                  block that offers withdrawing everyone instead. */}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setBulkConfirm("delete")}
                style={{ color: "var(--bg-err)" }}
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" style={{ color: "var(--bg-err)" }} />
                {t("deleteAll")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {!canMove && moveDisabledReason && (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                className="bg-btn ghost sm"
                title={moveDisabledReason}
                disabled
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {t("move")}
              </button>
              <HelpHint text={moveDisabledReason} />
            </span>
          )}
          {canMove && (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                className="bg-btn ghost sm"
                title={
                  selectedIds.length === 0
                    ? t("moveDisabledNoSelection")
                    : th("players.move")
                }
                disabled={selectedIds.length === 0}
                onClick={() => setMoveDialogOpen(true)}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                {selectedIds.length > 0
                  ? t("moveSelected", { count: selectedIds.length })
                  : t("move")}
              </button>
              <HelpHint text={th("players.move")} />
            </span>
          )}
          <button type="button" className="bg-btn acc sm" onClick={handleAdd} title={th("players.addPlayer")}>
            + {t("addPlayer")}
          </button>
        </div>
      )}
    </div>
  );
}
