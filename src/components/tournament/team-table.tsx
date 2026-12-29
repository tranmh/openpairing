// src/components/tournament/team-table.tsx
"use client";

import { useCallback, useState, useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HelpHint } from "@/components/ui/help-hint";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { ArrowUpDown, Pencil, Trash2, ArrowDownUp, UserMinus, UserCheck, ArrowRightLeft } from "lucide-react";
import { toast } from "sonner";
import { TeamForm } from "./team-form";
import { postTeamSort } from "./team-sort-request";
import { patchTeamActive, patchTeamWithdrawal } from "./team-active-request";
import { TeamWithdrawDialog } from "./team-withdraw-dialog";
import { getSortCheckScope } from "@/lib/pairing/sort-check-scope";
import { isTeamListSortedByAvgRating } from "@/lib/team/check-order";
import { StartingOrderNotice, shouldShowStartingOrderNotice } from "./starting-order-notice";
import { apiFetch } from "@/lib/client/api-fetch";
import { TeamClubDialog, teamClubLabel } from "@/components/league/team-club-dialog";
import { TeamMoveDialog, type TeamMoveTarget } from "@/components/league/team-move-dialog";
import { OfficialsPanel } from "@/components/league/captain/officials-panel";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ClubOption } from "@/components/league/league-api";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf, workaroundDispatcher } from "@/components/blocks/blocks-logic";

interface TeamMember {
  id: string;
  boardNumber: number;
  playerId: string;
  player: {
    id: string;
    name: string;
    ratingNational: number;
    ratingInternational: number;
  };
}

interface Team {
  id: string;
  name: string;
  shortName: string | null;
  startingRank: number;
  /** false = withdrawn: never paired again, its played matches stay. */
  active?: boolean;
  members: TeamMember[];
  /** Team leagues: the club it plays for and its number in it ("Club II"). */
  leagueClubId?: string | null;
  clubTeamNumber?: number | null;
  /** Final review B3: delegated to the club's admins by the director. */
  clubAdminsDelegated?: boolean;
  leagueClub?: ClubOption | null;
  /** League WTO port, phase 2: a joint team's second club (SVW WTO § 7). */
  secondLeagueClubId?: string | null;
  secondLeagueClub?: ClubOption | null;
  /** The round a withdrawn team's results stand up to, when the director named one (P7). */
  withdrawnAfterRound?: number | null;
  /** League WTO port, phase 5 (SVW WTO § 8 (2)): its matches struck, or its unfinished matches lost by forfeit. */
  withdrawalTreatment?: "STRUCK" | "FORFEIT_REST";
}

interface TeamTableProps {
  tournamentId: string;
  initialTeams: Team[];
  boardCount: number;
  sortingDisplay: string;
  /** Foreign ARBITER viewing someone else's tournament: rosters/ratings stay
   *  visible, every mutating affordance is hidden (APIs 403 anyway). */
  readOnly?: boolean;
  /** Drives the pre-R1 team-order notice (same scope as the R1 preflight). */
  tournamentType?: string;
  rrSortOrder?: string;
  rrMode?: string;
  /** A non-PENDING round exists — the starting order no longer matters. */
  hasRounds?: boolean;
  fideRatingType?: string;
  /** Team leagues: the club column and its editor (a division of a league season). */
  showClubs?: boolean;
  /** Team leagues, lineup mode: no team-order / board-order notice (`SortCheckSettings.leagueLineups`). */
  leagueLineups?: boolean;
  /** The withdraw dialog's bound: the tournament's rounds (planned, or written if more). */
  maxRound?: number;
  /** The latest completed round (the dialog's round when nothing better is known). */
  latestCompletedRound?: number;
  /** League: per team, its last round with a decided match (the dialog's suggestion). */
  suggestedWithdrawalRounds?: Record<string, number>;
  /** League WTO port, phase 6: the other divisions of the season a team can move to (empty = no move button). */
  moveTargets?: TeamMoveTarget[];
}

export function TeamTable({
  tournamentId,
  initialTeams,
  boardCount,
  sortingDisplay,
  readOnly = false,
  tournamentType = "",
  rrSortOrder = "rank",
  rrMode = "standard",
  hasRounds = false,
  fideRatingType = "FIDE_STANDARD",
  showClubs = false,
  leagueLineups = false,
  maxRound = 0,
  latestCompletedRound = 0,
  suggestedWithdrawalRounds = {},
  moveTargets = [],
}: TeamTableProps) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const th = useTranslations("arbiterHelp");
  const tSort = useTranslations("sortingDisplay");
  const tl = useTranslations("league");
  const [teams, setTeams] = useState<Team[]>(initialTeams);
  // The one seeding criterion (tournament setting "Sortierung/Anzeige").
  const criterionLabel = tSort(sortingDisplay, { fideType: fideRatingType });
  const sortScope = getSortCheckScope(tournamentType, { rrSortOrder, rrMode, leagueLineups });
  const teamOrderUnsorted = shouldShowStartingOrderNotice({
    readOnly,
    hasRounds,
    checksOrder: sortScope.order,
    sorted: isTeamListSortedByAvgRating(teams, sortingDisplay),
  });
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [clubTeam, setClubTeam] = useState<Team | null>(null);
  // Team leagues, Phase 5: the team's officials (captain, deputy, mail recipients).
  const [officialsTeam, setOfficialsTeam] = useState<Team | null>(null);
  const [movingTeam, setMovingTeam] = useState<Team | null>(null);
  // The withdraw dialog (P7, review finding 2): withdraw, or correct the round.
  const [withdrawing, setWithdrawing] = useState<{ team: Team; mode: "withdraw" | "correct" } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Explained blocks of the team list (docs/plans/arbiter-flexibility.md,
  // Phase 4): a re-sort of a schedule-bound team field after round 1, the
  // deletion of a team that was paired (withdraw it instead).
  const blocked = useBlockedAction();
  const [blockedTeamId, setBlockedTeamId] = useState<string | null>(null);

  const refreshTeams = useCallback(async () => {
    const res = await apiFetch<Team[]>(`/api/tournaments/${tournamentId}/teams`, { errorBody: "skip" });
    if (res.ok) {
      setTeams(res.data);
    }
  }, [tournamentId]);

  const deleteTeam = useCallback(async (teamId: string) => {
    setDeleteError(null);
    const res = await apiFetch(
      `/api/tournaments/${tournamentId}/teams/${teamId}`,
      { method: "DELETE", parse: "none", errorBody: "strict" }
    );
    if (res.ok) {
      refreshTeams();
    } else {
      // A paired team is never deleted: DELETE_TEAM_WITH_GAMES, withdraw it instead.
      const block = res.status === 409 ? blockOf(res.body) : null;
      if (block) {
        setBlockedTeamId(teamId);
        blocked.present({ block, sent: [], retry: async () => {} });
        return;
      }
      setDeleteError(res.error || tc("actionFailed"));
    }
    // `blocked.present` only sets state; the hook object is new each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentId, refreshTeams, tc]);

  // Withdraw / reinstate (docs/plans/arbiter-flexibility.md, Phase 2).
  const setTeamActive = useCallback(async (team: Team, active: boolean) => {
    // League WTO port, phase 5: a reinstatement over forfeits changed since
    // the withdrawal is an explained block; accepted, it is sent again.
    await blocked.run((acks) => patchTeamActive(tournamentId, team.id, active, undefined, acks), {
      onSuccess: (data) => {
        toast.success(active ? t("reinstated", { name: team.name }) : t("withdrawn", { name: team.name }));
        // Reinstated while a Swiss team round is paired without the team: the
        // explained notice (REINSTATED_OPEN_ROUND, F-A3) — pair by hand or a bye.
        if (active && data?.notice) toast.warning(data.notice.reason, { duration: 15000 });
        refreshTeams();
      },
      onError: (res) => {
        toast.error(res.error || tc("actionFailed"));
      },
    });
    // `blocked.run` only sets state; the hook object is new each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tournamentId, refreshTeams, t, tc]);

  // Withdraw with or without a named round, or correct the round later.
  // League WTO port, phase 5 (SVW WTO § 8 (2)): in a team round robin with a
  // strike threshold the treatment (struck / remaining matches lost by
  // forfeit) comes back as an explained block naming it before anything is
  // written; the withdraw dialog closes and the block dialog takes over.
  async function submitWithdrawal(team: Team, mode: "withdraw" | "correct", body: { active?: false; withdrawnAfterRound?: number | null }) {
    // "offered" until a handler says otherwise: a block was presented.
    let outcome = "offered" as "done" | "failed" | "offered";
    await blocked.run((acks) => patchTeamWithdrawal(tournamentId, team.id, body, undefined, acks), {
      onSuccess: () => {
        outcome = "done";
        toast.success(mode === "withdraw" ? t("withdrawn", { name: team.name }) : t("withdrawalRound.corrected", { name: team.name }));
        refreshTeams();
      },
      onError: (res) => {
        outcome = "failed";
        toast.error(res.error || tc("actionFailed"));
      },
    });
    // A block offered: the withdraw dialog closes, the block dialog answers.
    return outcome !== "failed";
  }

  async function sortTeams(mode: string) {
    // Sort menu and the pre-R1 notice's inline action: never fail silently.
    const result = await postTeamSort({ tournamentId, mode, fetch });
    if (result.ok) {
      refreshTeams();
    } else if (result.block) {
      // Class ii: the dialog says why and links the ways out.
      blocked.present({ block: result.block, sent: [], retry: async () => {} });
    } else {
      toast.error(result.error || tc("actionFailed"));
    }
  }

  // The block's action workarounds this list performs (links need none):
  // "withdraw the team instead" — PATCH active: false, its matches kept.
  const { actionIds: blockActionIds, onWorkaround: handleBlockWorkaround } = workaroundDispatcher({
    withdrawTeam: () => {
      blocked.dismiss();
      const team = teams.find((x) => x.id === blockedTeamId);
      if (team && team.active !== false) setWithdrawing({ team, mode: "withdraw" });
    },
  });

  const getAvgRating = useCallback((members: TeamMember[]): number => {
    if (members.length === 0) return 0;
    const useInt =
      sortingDisplay === "INTERNATIONAL_RATING" ||
      sortingDisplay === "INTERNATIONAL_RATING_ONLY";
    const sum = members.reduce(
      (acc, m) =>
        acc + (useInt ? m.player.ratingInternational : m.player.ratingNational),
      0
    );
    return Math.round(sum / members.length);
  }, [sortingDisplay]);

  const columns = useMemo<ColumnDef<Team>[]>(() => {
    const cols: ColumnDef<Team>[] = [
      {
        accessorKey: "startingRank",
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            #
            <ArrowUpDown className="ml-1 h-3 w-3" />
          </Button>
        ),
        cell: ({ row }) => row.original.startingRank,
        size: 60,
      },
      {
        accessorKey: "name",
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            {tc("name")}
            <ArrowUpDown className="ml-1 h-3 w-3" />
          </Button>
        ),
        cell: ({ row }) =>
          row.original.active === false ? (
            <span className="text-muted-foreground" data-testid={`team-withdrawn-${row.original.id}`}>
              {row.original.name}
              <span className="ml-2 text-xs">({t("withdrawnBadge")})</span>
              {row.original.withdrawalTreatment && (
                <span className="ml-2 text-xs" data-testid={`team-withdrawal-treatment-${row.original.id}`}>
                  {row.original.withdrawalTreatment === "STRUCK" ? t("withdrawalTreatment.struck") : t("withdrawalTreatment.forfeitRest")}
                </span>
              )}
              <span className="ml-2 text-xs" data-testid={`team-withdrawn-round-${row.original.id}`}>
                {typeof row.original.withdrawnAfterRound === "number"
                  ? t("withdrawalRound.storedBadge", { round: row.original.withdrawnAfterRound })
                  : t("withdrawalRound.inferredBadge")}
              </span>
              {!readOnly && (
                <Button
                  variant="link"
                  size="sm"
                  className="ml-1 h-auto p-0 text-xs"
                  onClick={() => setWithdrawing({ team: row.original, mode: "correct" })}
                  data-testid={`team-withdrawn-round-edit-${row.original.id}`}
                  aria-label={t("withdrawalRound.correctTitle", { name: row.original.name })}
                >
                  {t("withdrawalRound.correct")}
                </Button>
              )}
            </span>
          ) : (
            row.original.name
          ),
      },
      {
        accessorKey: "shortName",
        header: t("shortName"),
        cell: ({ row }) => row.original.shortName || "—",
      },
      ...(showClubs || teams.some((team) => team.leagueClub)
        ? [
            {
              id: "club",
              header: tl("teamClub.column"),
              cell: ({ row }) =>
                readOnly ? (
                  teamClubLabel(row.original)
                ) : (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => setClubTeam(row.original)}
                    data-testid={`team-club-${row.original.id}`}
                    aria-label={tl("teamClub.edit", { team: row.original.name })}
                  >
                    {teamClubLabel(row.original)}
                  </Button>
                ),
            } satisfies ColumnDef<Team>,
          ]
        : []),
      ...(leagueLineups && !readOnly
        ? [
            {
              id: "officials",
              header: tl("officials.column"),
              cell: ({ row }) => (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto p-0"
                  onClick={() => setOfficialsTeam(row.original)}
                  data-testid={`team-officials-${row.original.id}`}
                  aria-label={tl("officials.edit", { team: row.original.name })}
                >
                  {tl("officials.manage")}
                </Button>
              ),
            } satisfies ColumnDef<Team>,
          ]
        : []),
      {
        id: "members",
        header: t("members"),
        cell: ({ row }) => {
          const count = row.original.members.length;
          return (
            <span
              className={
                count >= boardCount ? "text-green-600" : "text-yellow-600"
              }
            >
              {count} / {boardCount}
            </span>
          );
        },
      },
      {
        id: "avgRating",
        header: ({ column }) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            {t("avgRating")}
            <ArrowUpDown className="ml-1 h-3 w-3" />
          </Button>
        ),
        accessorFn: (row) => getAvgRating(row.members),
        cell: ({ getValue }) => getValue() || "—",
      },
    ];
    if (!readOnly) {
      cols.push({
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex gap-1 justify-end">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={t("editTeam")}
              title={t("editTeam")}
              onClick={() => {
                setEditingTeam(row.original);
                setSheetOpen(true);
              }}
            >
              <Pencil className="h-4 w-4" />
            </Button>
            {moveTargets.length > 0 && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={tl("teamMove.open", { team: row.original.name })}
                title={tl("teamMove.open", { team: row.original.name })}
                onClick={() => setMovingTeam(row.original)}
                data-testid={`team-move-${row.original.id}`}
              >
                <ArrowRightLeft className="h-4 w-4" />
              </Button>
            )}
            {row.original.active === false ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("reinstate")}
                title={t("reinstate")}
                onClick={() => void setTeamActive(row.original, true)}
                data-testid={`team-reinstate-${row.original.id}`}
              >
                <UserCheck className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("withdraw")}
                title={t("withdraw")}
                onClick={() => setWithdrawing({ team: row.original, mode: "withdraw" })}
                data-testid={`team-withdraw-${row.original.id}`}
              >
                <UserMinus className="h-4 w-4" />
              </Button>
            )}
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-red-500 hover:text-red-700"
                    aria-label={t("deleteTeam")}
                    title={t("deleteTeam")}
                  />
                }
              >
                <Trash2 className="h-4 w-4" />
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("deleteTeam")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("deleteTeamConfirm", { name: row.original.name })}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => deleteTeam(row.original.id)}
                  >
                    {tc("delete")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        ),
        size: 120,
      });
    }
    return cols;
  }, [boardCount, deleteTeam, getAvgRating, readOnly, setTeamActive, t, tc, tl, showClubs, teams, leagueLineups, moveTargets.length]);

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table's useReactTable cannot be memoized; advisory only
  const table = useReactTable({
    data: teams,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 max-w-xs w-full">
          <Input
            placeholder={t("searchTeams")}
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
          />
          <HelpHint text={th("teams.search")} />
        </div>
        {!readOnly && (
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  title={th("teams.sort", { criterion: criterionLabel })}
                />
              }
            >
              <ArrowDownUp className="mr-2 h-4 w-4" />
              {t("sort")}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => sortTeams("alphabetical")}>
                {t("alphabetical")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => sortTeams("rating_avg")}>
                {t("byAverageRating")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => sortTeams("random")}>
                {t("randomDraw")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            onClick={() => {
              setEditingTeam(null);
              setSheetOpen(true);
            }}
            title={th("teams.addTeam")}
          >
            + {t("addTeam")}
          </Button>
        </div>
        )}
      </div>

      {deleteError && (
        <p className="text-sm text-red-500">{deleteError}</p>
      )}

      {teamOrderUnsorted && (
        <StartingOrderNotice
          testId="team-order-not-sorted"
          message={t("teamOrderNotYetSorted", { criterion: criterionLabel })}
          actionLabel={t("byAverageRating")}
          onAction={() => sortTeams("rating_avg")}
        />
      )}

      {/* Table */}
      {teams.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-12 text-center">
          <p className="text-lg font-medium">{t("noTeams")}</p>
          <p className="text-sm text-muted-foreground mb-4">
            {t("noTeamsDescription")}
          </p>
          {!readOnly && (
            <Button
              onClick={() => {
                setEditingTeam(null);
                setSheetOpen(true);
              }}
            >
              {t("addTeam")}
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="border-b bg-muted/50">
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      className="px-3 py-2 text-left font-medium"
                      style={{ width: header.getSize() !== 150 ? header.getSize() : undefined }}
                    >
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
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="border-b hover:bg-muted/25">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-2">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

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

      {!readOnly && (
        <TeamWithdrawDialog
          team={withdrawing?.team ?? null}
          mode={withdrawing?.mode ?? "withdraw"}
          league={showClubs}
          maxRound={maxRound}
          latestCompletedRound={latestCompletedRound}
          suggestedRound={withdrawing ? suggestedWithdrawalRounds[withdrawing.team.id] : null}
          onSubmit={(body) => (withdrawing ? submitWithdrawal(withdrawing.team, withdrawing.mode, body) : Promise.resolve(false))}
          onClose={() => setWithdrawing(null)}
        />
      )}

      {!readOnly && leagueLineups && (
        <Dialog open={officialsTeam !== null} onOpenChange={(open) => !open && setOfficialsTeam(null)}>
          <DialogContent className="max-w-xl" data-testid="team-officials-dialog">
            <DialogHeader>
              <DialogTitle>{tl("officials.title", { team: officialsTeam?.name ?? "" })}</DialogTitle>
              <DialogDescription>{tl("officials.description")}</DialogDescription>
            </DialogHeader>
            {officialsTeam && <OfficialsPanel key={officialsTeam.id} target={{ kind: "team", teamId: officialsTeam.id }} />}
          </DialogContent>
        </Dialog>
      )}

      {!readOnly && moveTargets.length > 0 && (
        <TeamMoveDialog
          tournamentId={tournamentId}
          team={movingTeam}
          targets={moveTargets}
          onClose={() => setMovingTeam(null)}
          onMoved={() => void refreshTeams()}
        />
      )}

      {!readOnly && (
        <TeamClubDialog
          tournamentId={tournamentId}
          team={clubTeam}
          onClose={() => setClubTeam(null)}
          onSaved={() => void refreshTeams()}
        />
      )}

      {!readOnly && (
        <TeamForm
          tournamentId={tournamentId}
          boardCount={boardCount}
          open={sheetOpen}
          onOpenChange={(open) => {
            setSheetOpen(open);
            if (!open) setEditingTeam(null);
          }}
          editingTeam={editingTeam}
          onSaved={refreshTeams}
          hasRounds={hasRounds}
        />
      )}
    </div>
  );
}
