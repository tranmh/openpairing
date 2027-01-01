import { PlayerName } from "@/components/pairing/player-card";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { buildPlayerDetailColumns } from "./player-table-detail-columns";
import { SortHeader, startInt, startNat } from "./player-table-sort-header";
import type { Player, PlayerColumnsContext } from "./player-table-types";

/**
 * The PlayerTable column definitions (the second half, from the
 * hidden-by-default columns on, lives in player-table-detail-columns.tsx).
 * Display order is PLAYER_COLUMN_KEYS (player-table-columns.ts).
 *
 * Called from inside PlayerTable's `columns` useMemo with a context object
 * built in that callback, so every cell closes over the values (and handlers)
 * of the render that last (re)built the memo.
 */
export function buildPlayerColumns(ctx: PlayerColumnsContext): ColumnDef<Player>[] {
  const { t, tc, canMove, hasRounds, isSchoolTournament } = ctx;
  return [
    ...(canMove
      ? [
          {
            id: "select",
            enableHiding: false,
            enableSorting: false,
            header: ({ table }) => (
              <Checkbox
                checked={table.getIsAllRowsSelected()}
                indeterminate={
                  !table.getIsAllRowsSelected() &&
                  table.getIsSomeRowsSelected()
                }
                onCheckedChange={(value) =>
                  table.toggleAllRowsSelected(!!value)
                }
                aria-label={t("selectAll")}
              />
            ),
            cell: ({ row }) => (
              <Checkbox
                checked={row.getIsSelected()}
                onCheckedChange={(value) => row.toggleSelected(!!value)}
                aria-label={t("selectRow", { name: row.original.name })}
              />
            ),
          } satisfies ColumnDef<Player>,
        ]
      : []),
    {
      accessorKey: "startingRank",
      header: ({ column }) => (
        <SortHeader
          label={t("sno")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => row.original.startingRank,
    },
    {
      accessorKey: "name",
      header: ({ column }) => (
        <SortHeader
          label={tc("name")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => (
        <span
          style={{
            fontWeight: 500,
            color: row.original.active ? undefined : "var(--bg-muted)",
            textDecoration: row.original.active ? undefined : "line-through",
          }}
        >
          <PlayerName id={row.original.id} name={row.original.name} />
          {!row.original.active && (
            <span className="bg-tag muted" style={{ marginLeft: 8 }}>
              {t("withdrawn")}
            </span>
          )}
        </span>
      ),
    },
    {
      accessorKey: "title",
      meta: { label: tc("title") },
      header: ({ column }) => (
        <SortHeader
          label={tc("title")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => (
        <span style={{ color: "var(--bg-accent)", fontWeight: 600 }}>
          {row.original.title ?? ""}
        </span>
      ),
    },
    {
      id: "ratingNationalStart",
      accessorFn: (row) => startNat(row),
      meta: { label: hasRounds ? t("natRatingStart") : t("rtgNat") },
      header: ({ column }) => (
        <SortHeader
          label={hasRounds ? t("natRatingStart") : t("rtgNat")}
          title={hasRounds ? tc("ratingCurrentVsStartTooltip") : undefined}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => (
        <span className="num right">{startNat(row.original)}</span>
      ),
    },
    ...(hasRounds
      ? [
          {
            id: "ratingNationalCurrent",
            accessorFn: (row: Player) => row.ratingNational,
            meta: { label: t("natRatingCurrent"), nonFideSort: true },
            header: ({ column }) => (
              <SortHeader
                label={t("natRatingCurrent")}
                title={tc("ratingCurrentTooltip")}
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              />
            ),
            cell: ({ row }) => {
              const start = startNat(row.original);
              const current = row.original.ratingNational;
              const delta = current - start;
              return (
                <span className="num right">
                  {current}
                  {delta !== 0 && (
                    <span
                      style={{
                        marginLeft: 4,
                        fontSize: "0.6875rem",
                        color: delta > 0 ? "var(--bg-ok)" : "var(--bg-err)",
                      }}
                    >
                      {delta > 0 ? (
                        <ArrowUp className="inline h-3 w-3" />
                      ) : (
                        <ArrowDown className="inline h-3 w-3" />
                      )}
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  )}
                </span>
              );
            },
          } satisfies ColumnDef<Player>,
        ]
      : []),
    {
      id: "ratingInternationalStart",
      accessorFn: (row) => startInt(row),
      meta: { label: hasRounds ? t("intRatingStart") : t("rtgInt") },
      header: ({ column }) => (
        <SortHeader
          label={hasRounds ? t("intRatingStart") : t("rtgInt")}
          title={hasRounds ? tc("ratingCurrentVsStartTooltip") : undefined}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => (
        <span className="num right">{startInt(row.original)}</span>
      ),
    },
    ...(hasRounds
      ? [
          {
            id: "ratingInternationalCurrent",
            accessorFn: (row: Player) => row.ratingInternational,
            meta: { label: t("intRatingCurrent"), nonFideSort: true },
            header: ({ column }) => (
              <SortHeader
                label={t("intRatingCurrent")}
                title={tc("ratingCurrentTooltip")}
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              />
            ),
            cell: ({ row }) => {
              const start = startInt(row.original);
              const current = row.original.ratingInternational;
              const delta = current - start;
              return (
                <span className="num right">
                  {current}
                  {delta !== 0 && (
                    <span
                      style={{
                        marginLeft: 4,
                        fontSize: "0.6875rem",
                        color: delta > 0 ? "var(--bg-ok)" : "var(--bg-err)",
                      }}
                    >
                      {delta > 0 ? (
                        <ArrowUp className="inline h-3 w-3" />
                      ) : (
                        <ArrowDown className="inline h-3 w-3" />
                      )}
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  )}
                </span>
              );
            },
          } satisfies ColumnDef<Player>,
        ]
      : []),
    {
      accessorKey: "federation",
      meta: { label: t("fed") },
      header: ({ column }) => (
        <SortHeader
          label={t("fed")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      accessorKey: "club",
      meta: { label: isSchoolTournament ? t("clubOrSchool") : tc("club") },
      header: ({ column }) => (
        <SortHeader
          label={isSchoolTournament ? t("clubOrSchool") : tc("club")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    ...(isSchoolTournament
      ? [
          {
            accessorKey: "klassenstufe",
            meta: { label: t("klassenstufe") },
            header: ({ column }) => (
              <SortHeader
                label={t("klassenstufe")}
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              />
            ),
          } satisfies ColumnDef<Player>,
        ]
      : []),
    {
      accessorKey: "sex",
      meta: { label: t("sex") },
      header: ({ column }) => (
        <SortHeader
          label={t("sex")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    ...buildPlayerDetailColumns(ctx),
  ];
}
