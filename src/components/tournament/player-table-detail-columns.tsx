import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Trash2, UserX, UserCheck } from "lucide-react";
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
import { isSystem } from "@/lib/tournament-types";
import { ageClassFor, ageClassLabel } from "@/lib/category/age-class";
import { SortHeader } from "./player-table-sort-header";
import type { Player, PlayerColumnsContext } from "./player-table-types";

/**
 * Second half of the PlayerTable column definitions (see
 * player-table-column-defs.tsx): the hidden-by-default columns, the
 * Scheveningen group chip, the Swiss subgroup select and the per-row actions.
 * The group chip's PATCH goes through `handleSetGroup` (use-player-actions.ts),
 * which fails silently.
 */
export function buildPlayerDetailColumns(ctx: PlayerColumnsContext): ColumnDef<Player>[] {
  const {
    t,
    tc,
    th,
    rrMode,
    readOnly,
    tournamentType,
    subgroups,
    ageClasses,
    ageClassCutoff,
    handleSetGroup,
    handleAssignSubgroup,
    handleEdit,
    handleToggleActive,
    handleDelete,
  } = ctx;
  return [
    // Hidden by default columns
    {
      accessorKey: "email",
      meta: { label: tc("email") },
      header: ({ column }) => (
        <SortHeader
          label={tc("email")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      accessorKey: "fideId",
      meta: { label: t("fideId") },
      header: ({ column }) => (
        <SortHeader
          label={t("fideId")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      accessorKey: "nationalId",
      meta: { label: t("nationalId") },
      header: ({ column }) => (
        <SortHeader
          label={t("nationalId")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      accessorKey: "birthDate",
      meta: { label: t("birthDate") },
      header: ({ column }) => (
        <SortHeader
          label={t("birthDate")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) =>
        row.original.birthDate
          ? new Date(row.original.birthDate).toISOString().split("T")[0]
          : "",
    },
    {
      // The youngest class the player fits (UTC, src/lib/category/age-class.ts);
      // sorted by the class, players without one last.
      id: "ageClass",
      accessorFn: (row: Player) => ageClassFor(row.birthDate, ageClasses, ageClassCutoff) ?? undefined,
      sortUndefined: "last",
      meta: { label: t("ageClass") },
      header: ({ column }) => (
        <SortHeader
          label={t("ageClass")}
          title={th("players.ageClass")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ getValue }) => {
        const years = getValue() as number | undefined;
        return years === undefined ? "\u2013" : ageClassLabel(years);
      },
    } satisfies ColumnDef<Player>,
    {
      accessorKey: "group",
      meta: { label: t("group") },
      header: ({ column }) => (
        <SortHeader
          label={t("group")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => {
        const group = row.getValue("group") as string | null;
        if (rrMode !== "scheveningen" || readOnly) return group || "\u2014";
        return (
          <button
            type="button"
            className={`bg-chip${group === "A" ? " on" : ""}`}
            style={{ cursor: "pointer" }}
            onClick={async () => {
              const newGroup = group === "A" ? "B" : "A";
              await handleSetGroup(row.original.id, newGroup);
            }}
          >
            {group || "\u2014"}
          </button>
        );
      },
    },
    // Swiss subgroup (individual Swiss only): point-tied players prefer
    // opponents from their own subgroup at round generation. Managed via
    // the SubgroupManager dialog; assigned inline here.
    ...(isSystem(tournamentType, "SWISS")
      ? [
          {
            id: "subgroup",
            accessorFn: (row: Player) =>
              subgroups.find((s) => s.id === row.subgroupId)?.name ?? "",
            meta: { label: t("subgroup") },
            header: ({ column }) => (
              <SortHeader
                label={t("subgroup")}
                title={th("players.subgroup")}
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              />
            ),
            cell: ({ row }) => {
              const current = row.original.subgroupId;
              const currentName =
                subgroups.find((s) => s.id === current)?.name ?? null;
              if (readOnly || subgroups.length === 0) {
                return currentName || "—";
              }
              return (
                <Select
                  value={current ?? "none"}
                  onValueChange={(v) =>
                    handleAssignSubgroup(
                      row.original,
                      !v || v === "none" ? null : v
                    )
                  }
                  items={Object.fromEntries([
                    ["none", "—"],
                    ...subgroups.map((s) => [s.id, s.name]),
                  ])}
                >
                  <SelectTrigger
                    className="w-[120px]"
                    aria-label={t("subgroup")}
                    data-testid={`subgroup-select-${row.original.startingRank}`}
                  >
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{"—"}</SelectItem>
                    {subgroups.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              );
            },
          } satisfies ColumnDef<Player>,
        ]
      : []),
    {
      accessorKey: "kFactor",
      meta: { label: t("kFactor") },
      header: ({ column }) => (
        <SortHeader
          label={t("kFactor")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      accessorKey: "clubNumber",
      meta: { label: t("clubNo") },
      header: ({ column }) => (
        <SortHeader
          label={t("clubNo")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      accessorKey: "type",
      meta: { label: tc("type") },
      header: ({ column }) => (
        <SortHeader
          label={tc("type")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
    },
    {
      id: "publicRemark",
      accessorFn: (row: Player) => row.publicRemark ?? "",
      meta: { label: t("publicRemark") },
      header: ({ column }) => (
        <SortHeader
          label={t("publicRemark")}
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        />
      ),
      cell: ({ row }) => <RemarkCell text={row.original.publicRemark} />,
    } satisfies ColumnDef<Player>,
    // The staff remark: never built for read-only viewers (who do not
    // receive it either, src/lib/player-read-only.ts).
    ...(readOnly
      ? []
      : [
          {
            id: "staffRemark",
            accessorFn: (row: Player) => row.staffRemark ?? "",
            meta: { label: t("staffRemark") },
            header: ({ column }) => (
              <SortHeader
                label={t("staffRemark")}
                onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
              />
            ),
            cell: ({ row }) => <RemarkCell text={row.original.staffRemark} />,
          } satisfies ColumnDef<Player>,
        ]),
    // Actions column — omitted entirely for read-only viewers
    ...(readOnly
      ? []
      : [
          {
            id: "actions",
            header: "",
            enableHiding: false,
            cell: ({ row }) => (
              <div className="flex gap-1 print:hidden">
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  style={{ padding: "4px 8px" }}
                  onClick={() => handleEdit(row.original)}
                  aria-label={tc("edit")}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  style={{ padding: "4px 8px" }}
                  title={row.original.active ? t("withdraw") : t("reactivate")}
                  aria-label={row.original.active ? t("withdraw") : t("reactivate")}
                  onClick={() => handleToggleActive(row.original)}
                >
                  {row.original.active ? (
                    <UserX className="h-3.5 w-3.5" style={{ color: "var(--bg-warn)" }} />
                  ) : (
                    <UserCheck className="h-3.5 w-3.5" style={{ color: "var(--bg-ok)" }} />
                  )}
                </button>
                {/* Offered after the start too: a player with games is
                    refused by the server's explained block, whose way out
                    is withdrawing them (docs/plans/arbiter-flexibility.md). */}
                <AlertDialog>
                  <AlertDialogTrigger
                    render={
                      <button
                        type="button"
                        className="bg-btn ghost sm"
                        style={{ padding: "4px 8px" }}
                        aria-label={tc("delete")}
                      />
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" style={{ color: "var(--bg-err)" }} />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("deletePlayer")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("deletePlayerConfirm", { name: row.original.name })}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleDelete(row.original.id)}
                      >
                        {tc("delete")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            ),
            enableSorting: false,
          } satisfies ColumnDef<Player>,
        ]),
  ];
}

/** A remark cell: one line, cut with an ellipsis, the full text on hover. */
function RemarkCell({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <span
      title={text}
      style={{
        display: "inline-block",
        maxWidth: 240,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        verticalAlign: "bottom",
      }}
    >
      {text}
    </span>
  );
}
