"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  flexRender,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  buildFilterOptions,
  selectPlayersForFilter,
} from "@/lib/category/player-filter";
import { matchesPlayerSearch } from "./player-search";
import { defaultAgeClassCutoff, parseAgeClasses } from "@/lib/category/age-class";
import { StartingOrderNotice, shouldShowStartingOrderNotice } from "./starting-order-notice";
import { DEFAULT_SORTING_DISPLAY, isSortedByRating } from "@/lib/player-sorting";
import { buildPlayerColumns } from "./player-table-column-defs";
import { PlayerTableDialogs } from "./player-table-dialogs";
import {
  canMovePlayers,
  checksPlayerStartingOrder,
  isSortedByCurrentRating,
  selectedRowIds,
} from "./player-table-logic";
import { PlayerTableToolbar } from "./player-table-toolbar";
import type { Player, PlayerTableProps } from "./player-table-types";
import { usePlayerActions } from "./use-player-actions";

/**
 * The players page table. Its siblings: types in player-table-types.ts,
 * requests in player-table-api.ts, state + handlers in use-player-actions.ts,
 * pure derived values in player-table-logic.ts, the
 * column definitions in player-table-column-defs.tsx (+ -detail-columns.tsx,
 * -sort-header.tsx), the toolbar and the dialogs in player-table-toolbar.tsx /
 * player-table-dialogs.tsx. Scan tests read all of them through
 * readComponentSources (src/test/read-component-sources.ts).
 */
export function PlayerTable({ tournamentId, tournamentType, isSchoolTournament = false, publicSlug, initialPlayers, ageGroups, ageClassCutoff, categories = [], sortingDisplay = DEFAULT_SORTING_DISPLAY, rrMode = "standard", rrSortOrder = "rank", rrGrouped = false, clubSeeded = false, hasRounds = false, fideRatingType, readOnly = false, moveTargets = [], hasEvent = false, initialSubgroups = [], pairingEngine, fideModeActive = false }: PlayerTableProps) {
  const t = useTranslations("player");
  const tc = useTranslations("common");
  const th = useTranslations("arbiterHelp");
  const tSort = useTranslations("sortingDisplay");
  // Age classes (U-n tokens of the tournament's age groups) and the cutoff
  // date in effect for the age-class column.
  const ageClasses = parseAgeClasses(ageGroups.join(","));
  const cutoff = ageClassCutoff ?? defaultAgeClassCutoff(null).toISOString();
  const actions = usePlayerActions({
    tournamentId,
    initialPlayers,
    initialSubgroups,
    hasAgeClasses: ageClasses.length > 0,
    rrMode,
    hasRounds,
    fideRatingType,
    readOnly,
  });
  const {
    players,
    subgroups,
    sorting,
    setSorting,
    globalFilter,
    setGlobalFilter,
    columnVisibility,
    setColumnVisibility,
    rowSelection,
    setRowSelection,
    filterValue,
    resorting,
    deleteError,
    handleAdd,
    handleResortPreRounds,
    handleSetGroup,
    handleAssignSubgroup,
    handleEdit,
    handleToggleActive,
    handleDelete,
  } = actions;
  // The one seeding criterion (tournament setting "Sortierung/Anzeige"), named
  // in the resort help text and the pre-R1 starting-order notice.
  const criterionLabel = tSort(sortingDisplay, {
    fideType: fideRatingType ?? "FIDE_STANDARD",
  });
  // Pre-R1 only, and only where the player starting rank decides round 1
  // (same per-type scope as the POST /rounds preflight; for team types the
  // team list is what counts — see TeamTable).
  const startingOrderUnsorted = shouldShowStartingOrderNotice({
    readOnly,
    hasRounds,
    checksOrder: checksPlayerStartingOrder(tournamentType, { rrSortOrder, rrMode, rrGrouped }),
    sorted: clubSeeded || isSortedByRating(
      players.filter((p) => p.active),
      sortingDisplay,
    ),
  });

  // The move action is available for editable tournaments that have at least
  // one sibling section in the same event, before or after the start (the
  // dialog explains a move after it). When it is unavailable the button stays
  // VISIBLE but disabled, with the reason — hiding it entirely made arbiters
  // believe the feature doesn't exist.
  const canMove = canMovePlayers({ readOnly, moveTargetCount: moveTargets.length });
  const moveDisabledReason = readOnly
    ? null
    : !hasEvent
      ? t("moveNoEvent")
      : moveTargets.length === 0
        ? t("moveNoSiblings")
        : null;

  // The context is built inside the callback from this render's values, so
  // the cells capture exactly what the former inline body captured. The
  // dependency array is unchanged on purpose (rebuild timing is a recorded
  // follow-up, not part of the split). The age classes and their cutoff come
  // from the tournament settings, which do not change while the page lives.
  const columns: ColumnDef<Player>[] = useMemo(
    () =>
      buildPlayerColumns({
        t,
        tc,
        th,
        canMove,
        hasRounds,
        isSchoolTournament,
        rrMode,
        readOnly,
        tournamentType,
        subgroups,
        ageClasses,
        ageClassCutoff: cutoff,
        handleSetGroup,
        handleAssignSubgroup,
        handleEdit,
        handleToggleActive,
        handleDelete,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tournamentId, hasRounds, rrMode, readOnly, isSchoolTournament, canMove, tournamentType, subgroups]
  );

  // Pre-filter by category/group (outside TanStack Table state to ensure reactivity)
  const filterOptions = useMemo(
    () => buildFilterOptions(categories, ageGroups, players),
    [categories, ageGroups, players],
  );

  const filteredByGroup = useMemo(
    () => selectPlayersForFilter(players, filterValue, categories, sortingDisplay),
    [players, filterValue, categories, sortingDisplay],
  );

  const activeFilterLabel = useMemo(() => {
    if (filterValue === "all") return null;
    if (filterValue.startsWith("cat:")) {
      const id = filterValue.slice(4);
      return categories.find((c) => c.id === id)?.name ?? null;
    }
    if (filterValue.startsWith("grp:")) return filterValue.slice(4);
    if (filterValue === "missing:dwz") return t("missingDwz");
    if (filterValue === "missing:elo") return t("missingElo");
    return null;
  }, [filterValue, categories, t]);

  // The Tournament-DWZ snapshot is binding once R1 has been generated. Pre-R1
  // it should be NULL on every player; if any player has a non-NULL atStart
  // *before* R1, that's leaked state from the old eager-snapshot bug — surface
  // a recovery button so the arbiter can clear it without DB access.
  const hasFrozenSnapshot = useMemo(
    () =>
      players.some(
        (p) =>
          p.ratingNationalAtStart !== null ||
          p.ratingInternationalAtStart !== null,
      ),
    [players],
  );

  const sortByCurrentRating = useMemo(
    () => isSortedByCurrentRating(sorting),
    [sorting],
  );

  const table = useReactTable({
    data: filteredByGroup,
    columns,
    getRowId: (row) => row.id,
    state: { sorting, globalFilter, columnVisibility, rowSelection },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    enableRowSelection: canMove,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: (row, _columnId, filterValue) => {
      return matchesPlayerSearch(row.original, String(filterValue ?? ""));
    },
  });

  const selectedIds = useMemo(
    () => selectedRowIds(rowSelection),
    [rowSelection],
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <PlayerTableToolbar
        actions={actions}
        table={table}
        filterOptions={filterOptions}
        readOnly={readOnly}
        hasRounds={hasRounds}
        rrMode={rrMode}
        tournamentType={tournamentType}
        fideRatingType={fideRatingType}
        criterionLabel={criterionLabel}
        hasFrozenSnapshot={hasFrozenSnapshot}
        canMove={canMove}
        moveDisabledReason={moveDisabledReason}
        selectedIds={selectedIds}
      />

      {deleteError && (
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-err)" }}>{deleteError}</p>
      )}

      {startingOrderUnsorted && (
        <StartingOrderNotice
          testId="starting-order-not-sorted"
          message={t("startingOrderNotYetSorted", { criterion: criterionLabel })}
          actionLabel={t("resortStartingRank")}
          onAction={handleResortPreRounds}
          actionDisabled={resorting}
        />
      )}

      {hasRounds && sortByCurrentRating && (
        <p
          role="status"
          style={{
            border: "1px solid var(--bg-warn)",
            background: "color-mix(in srgb, var(--bg-warn) 10%, transparent)",
            color: "var(--bg-warn)",
            padding: "8px 12px",
            fontSize: "0.75rem",
          }}
        >
          {tc("sortByCurrentRatingNotFideCompliant")}
        </p>
      )}

      {/* Filtered count caption */}
      {activeFilterLabel && (
        <p
          style={{ fontSize: "0.6875rem", color: "var(--bg-muted)", letterSpacing: ".04em" }}
          data-testid="players-filter-count"
        >
          {t("filteredCount", { name: activeFilterLabel, count: filteredByGroup.length })}
        </p>
      )}

      {/* Table or Empty State */}
      {players.length === 0 ? (
        <div className="bg-empty">
          <h3>{t("noPlayers")}</h3>
          {!readOnly && (
            <button
              type="button"
              className="bg-btn acc"
              onClick={handleAdd}
              style={{ marginTop: 10 }}
            >
              + {t("addPlayer")}
            </button>
          )}
        </div>
      ) : (
        <div style={{ border: "1px solid var(--bg-rule)", overflowX: "auto" }}>
          <table className="bg-table">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <th key={header.id}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={table.getVisibleLeafColumns().length}
                    className="center"
                    style={{ padding: "24px 14px", color: "var(--bg-muted)" }}
                  >
                    {t("noMatchingPlayers")}
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    style={{ opacity: row.original.active ? 1 : 0.55 }}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <PlayerTableDialogs
        actions={actions}
        tournamentId={tournamentId}
        tournamentType={tournamentType}
        isSchoolTournament={isSchoolTournament}
        publicSlug={publicSlug}
        hasRounds={hasRounds}
        fideRatingType={fideRatingType}
        readOnly={readOnly}
        moveTargets={moveTargets}
        pairingEngine={pairingEngine}
        fideModeActive={fideModeActive}
        canMove={canMove}
        selectedIds={selectedIds}
      />
    </div>
  );
}
