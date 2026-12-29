// src/components/tournament/team-form.tsx
"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  teamFormSchema,
  type TeamFormValues,
  teamDefaults,
} from "@/lib/validations/team";
import { GripVertical, X, Plus } from "lucide-react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { apiFetch } from "@/lib/client/api-fetch";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { blockOf, type BlockPayload } from "@/components/blocks/blocks-logic";
import { createTeam } from "./late-entry-api";
import { noticeOf } from "./late-entry-logic";
import { LateEntryNoticeDialog, LateEntrySection, MissedRoundsEditor } from "./late-entry-section";
import { useLateEntry } from "./use-late-entry";
import { useMissedRoundsEditor } from "./use-missed-rounds-editor";

interface MemberPlayer {
  id: string;
  name: string;
  ratingNational: number;
  ratingInternational: number;
}

interface TeamMember {
  id: string;
  boardNumber: number;
  playerId: string;
  player: MemberPlayer;
}

interface Team {
  id: string;
  name: string;
  shortName: string | null;
  startingRank: number;
  members: TeamMember[];
}

interface TeamFormProps {
  tournamentId: string;
  boardCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTeam: Team | null;
  onSaved: () => void;
  /** True when at least one non-PENDING round exists: adding is a late entry. */
  hasRounds?: boolean;
}

// Draggable member row
function SortableMember({
  member,
  index,
  onRemove,
}: {
  member: MemberPlayer;
  index: number;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: member.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-2 rounded border px-2 py-1.5 bg-background"
    >
      <button
        type="button"
        className="cursor-grab touch-none text-muted-foreground"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="w-6 text-center text-xs font-medium text-muted-foreground">
        {index + 1}
      </span>
      <span className="flex-1 text-sm truncate">{member.name}</span>
      <span className="text-xs text-muted-foreground">
        {member.ratingNational}
      </span>
      <button
        type="button"
        onClick={onRemove}
        className="text-red-400 hover:text-red-600"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/** The add answered an explained block, already shown in the BlockedActionDialog. */
class BlockShown extends Error {}

export function TeamForm({
  tournamentId,
  boardCount,
  open,
  onOpenChange,
  editingTeam,
  onSaved,
  hasRounds = false,
}: TeamFormProps) {
  const t = useTranslations("team");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberPlayer[]>(() =>
    editingTeam ? editingTeam.members.map((m) => m.player) : [],
  );
  const [membersModified, setMembersModified] = useState(false);
  const [availablePlayers, setAvailablePlayers] = useState<MemberPlayer[]>([]);
  const [playerSearch, setPlayerSearch] = useState("");
  const [showPlayerDropdown, setShowPlayerDropdown] = useState(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const isEdit = !!editingTeam;

  const sensors = useSensors(useSensor(PointerSensor));

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<TeamFormValues>({
    resolver: zodResolver(teamFormSchema) as never,
    defaultValues: teamDefaults,
  });

  // Late entry (docs/plans/arbiter-flexibility.md, Phase 4): adding after the
  // start — a Swiss team's missed rounds (zero points or a bye), or why the
  // team is not paired (RR_TEAM / KNOCKOUT_TEAM); editing — the team's
  // missed rounds. A notice the add answered opens its own dialog.
  const blocked = useBlockedAction();
  const lateEntry = useLateEntry(tournamentId, "team", open && !isEdit);
  const missedRounds = useMissedRoundsEditor(
    tournamentId,
    "team",
    editingTeam?.id ?? null,
    open && isEdit && hasRounds,
    blocked,
  );
  const [addedNotice, setAddedNotice] = useState<BlockPayload | null>(null);
  const [closeAfterNotice, setCloseAfterNotice] = useState(false);

  // Populate the member list when the edited team changes (adjusting state
  // during render; the initial value above covers mount).
  const [prevEditingTeam, setPrevEditingTeam] = useState(editingTeam);
  if (editingTeam !== prevEditingTeam) {
    setPrevEditingTeam(editingTeam);
    setMembers(editingTeam ? editingTeam.members.map((m) => m.player) : []);
    setMembersModified(false);
  }

  // Populate the react-hook-form store (an external store) when editing.
  useEffect(() => {
    if (editingTeam) {
      reset({
        name: editingTeam.name,
        shortName: editingTeam.shortName ?? undefined,
      });
    } else {
      reset(teamDefaults);
    }
  }, [editingTeam, reset]);

  // Drop the available-player list as soon as the sheet closes or leaves
  // edit mode (adjusting state during render, not in the fetch effect).
  const showsAvailable = open && isEdit;
  const [prevShowsAvailable, setPrevShowsAvailable] = useState(showsAvailable);
  if (showsAvailable !== prevShowsAvailable) {
    setPrevShowsAvailable(showsAvailable);
    if (!showsAvailable) setAvailablePlayers([]);
  }

  // Fetch available (unassigned) players when sheet opens in edit mode
  useEffect(() => {
    if (!open || !isEdit) return;
    let cancelled = false;

    async function fetchAvailable() {
      // Get all players
      const playersRes = await apiFetch<
        { id: string; name: string; ratingNational: number; ratingInternational: number }[]
      >(`/api/tournaments/${tournamentId}/players`, { errorBody: "skip" });
      if (!playersRes.ok) return;
      const allPlayers: { id: string; name: string; ratingNational: number; ratingInternational: number }[] =
        playersRes.data;

      // Get all teams to find assigned player IDs
      const teamsRes = await apiFetch<Team[]>(
        `/api/tournaments/${tournamentId}/teams`,
        { errorBody: "skip" }
      );
      if (!teamsRes.ok) return;
      const allTeams: Team[] = teamsRes.data;

      const assignedIds = new Set<string>();
      for (const team of allTeams) {
        // Exclude current team's members (they can be re-assigned)
        if (editingTeam && team.id === editingTeam.id) continue;
        for (const m of team.members) {
          assignedIds.add(m.playerId);
        }
      }

      if (cancelled) return;
      setAvailablePlayers(
        allPlayers
          .filter((p) => !assignedIds.has(p.id))
          .map((p) => ({
            id: p.id,
            name: p.name,
            ratingNational: p.ratingNational,
            ratingInternational: p.ratingInternational,
          }))
      );
    }

    fetchAvailable();
    return () => {
      cancelled = true;
    };
  }, [open, isEdit, tournamentId, editingTeam]);

  /** Saves the team; an add after the start carries the missed rounds and may answer a notice. */
  async function saveTeam(data: TeamFormValues): Promise<{ id: string; notice: BlockPayload | null }> {
    if (!isEdit) {
      const created = await createTeam(tournamentId, data, lateEntry.body());
      if (!created.ok) {
        // An explained refusal (a finished tournament, F-A2) opens the
        // BlockedActionDialog with its way out instead of a bare error line.
        const block = created.status === 409 ? blockOf(created.body) : null;
        if (block) {
          blocked.present({ block, sent: [], retry: async () => undefined });
          throw new BlockShown();
        }
        throw new Error(created.error || tc("actionFailed"));
      }
      return { id: created.data.id, notice: noticeOf(created.data) };
    }

    const response = await apiFetch<{ id: string }>(
      `/api/tournaments/${tournamentId}/teams/${editingTeam!.id}`,
      {
        method: "PATCH",
        body: data,
        errorBody: "strict",
      },
    );

    if (!response.ok) {
      throw new Error(response.error || tc("actionFailed"));
    }

    const team = response.data;
    return { id: team.id, notice: null };
  }

  async function saveMembers(teamId: string) {
    const response = await apiFetch(
      `/api/tournaments/${tournamentId}/teams/${teamId}/members`,
      {
        method: "PUT",
        body: {
          members: members.map((m, i) => ({
            playerId: m.id,
            boardNumber: i + 1,
          })),
        },
        parse: "none",
        errorBody: "strict",
      }
    );

    if (!response.ok) {
      throw new Error(response.error || tc("actionFailed"));
    }
  }

  async function onSubmitAndClose(data: TeamFormValues) {
    setLoading(true);
    setError(null);
    try {
      const { id: teamId, notice } = await saveTeam(data);
      if (isEdit && membersModified) {
        await saveMembers(teamId);
      }
      onSaved();
      if (notice) {
        // The sheet closes once the arbiter has read the notice.
        setAddedNotice(notice);
        setCloseAfterNotice(true);
      } else {
        onOpenChange(false);
      }
      reset(teamDefaults);
      setMembers([]);
      lateEntry.resetSelection();
    } catch (e) {
      if (!(e instanceof BlockShown)) setError(e instanceof Error ? e.message : tc("actionFailed"));
    } finally {
      setLoading(false);
    }
  }

  async function onSubmitAndAddAnother(data: TeamFormValues) {
    setLoading(true);
    setError(null);
    try {
      const { notice } = await saveTeam(data);
      onSaved();
      reset(teamDefaults);
      setMembers([]);
      lateEntry.resetSelection();
      if (notice) setAddedNotice(notice);
      else setTimeout(() => nameRef.current?.focus(), 100);
    } catch (e) {
      if (!(e instanceof BlockShown)) setError(e instanceof Error ? e.message : tc("actionFailed"));
    } finally {
      setLoading(false);
    }
  }

  function closeAddedNotice() {
    setAddedNotice(null);
    if (closeAfterNotice) {
      setCloseAfterNotice(false);
      onOpenChange(false);
    } else {
      setTimeout(() => nameRef.current?.focus(), 100);
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = members.findIndex((m) => m.id === active.id);
    const newIndex = members.findIndex((m) => m.id === over.id);
    setMembers(arrayMove(members, oldIndex, newIndex));
    setMembersModified(true);
  }

  function addMember(player: MemberPlayer) {
    setMembers((prev) => [...prev, player]);
    setMembersModified(true);
    setPlayerSearch("");
    setShowPlayerDropdown(false);
  }

  function removeMember(playerId: string) {
    setMembers((prev) => prev.filter((m) => m.id !== playerId));
    setMembersModified(true);
  }

  // Filter available players: not already in members, matches search
  const filteredPlayers = availablePlayers.filter(
    (p) =>
      !members.some((m) => m.id === p.id) &&
      p.name.toLowerCase().includes(playerSearch.toLowerCase())
  );

  const { ref: nameRegRef, ...nameRegRest } = register("name");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{isEdit ? t("editTeam") : t("addTeam")}</SheetTitle>
          <SheetDescription>
            {isEdit ? t("updateDetails") : t("enterDetails")}
          </SheetDescription>
        </SheetHeader>

        <form className="space-y-6 p-4">
          {/* Team Info */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-medium uppercase text-muted-foreground">
              {t("teamInfo")}
            </legend>
            <div className="space-y-1">
              <Label htmlFor="teamName">{tc("name")} *</Label>
              <Input
                id="teamName"
                placeholder={t("namePlaceholder")}
                ref={(e) => {
                  nameRegRef(e);
                  nameRef.current = e;
                }}
                {...nameRegRest}
              />
              {errors.name && (
                <p className="text-xs text-red-500">{errors.name.message}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="shortName">{t("shortName")}</Label>
              <Input
                id="shortName"
                placeholder={t("shortNamePlaceholder")}
                {...register("shortName")}
              />
            </div>
          </fieldset>

          {/* Members (edit mode only) */}
          {isEdit && (
            <>
              <Separator />
              <fieldset className="space-y-3">
                <legend className="text-xs font-medium uppercase text-muted-foreground">
                  {t("members")}
                  <Badge
                    variant="outline"
                    className={`ml-2 ${members.length >= boardCount ? "text-green-600 border-green-600" : "text-yellow-600 border-yellow-600"}`}
                  >
                    {members.length} / {boardCount}
                  </Badge>
                </legend>

                {members.length > 0 ? (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={members.map((m) => m.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <div className="space-y-1">
                        {members.map((member, index) => (
                          <SortableMember
                            key={member.id}
                            member={member}
                            index={index}
                            onRemove={() => removeMember(member.id)}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("noMembers")}
                  </p>
                )}

                {/* Add Player */}
                <div className="relative">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full border-dashed"
                    onClick={() => setShowPlayerDropdown(!showPlayerDropdown)}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    {t("addPlayerToTeam")}
                  </Button>

                  {showPlayerDropdown && (
                    <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover shadow-lg">
                      <div className="p-2">
                        <Input
                          placeholder={t("searchPlayers")}
                          value={playerSearch}
                          onChange={(e) => setPlayerSearch(e.target.value)}
                          autoFocus
                        />
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        {filteredPlayers.length === 0 ? (
                          <p className="p-3 text-sm text-muted-foreground">
                            {t("noAvailablePlayers")}
                          </p>
                        ) : (
                          filteredPlayers.slice(0, 20).map((player) => (
                            <button
                              key={player.id}
                              type="button"
                              className="flex w-full items-center justify-between px-3 py-2 text-sm hover:bg-muted"
                              onClick={() => addMember(player)}
                            >
                              <span>{player.name}</span>
                              <span className="text-xs text-muted-foreground">
                                {player.ratingNational}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </fieldset>
            </>
          )}

          {/* Late entry: missed rounds / notice (add), missed rounds (edit). */}
          {!isEdit && (
            <LateEntrySection
              info={lateEntry.info}
              selection={lateEntry.selection}
              onChoose={lateEntry.choose}
              entity="team"
              idPrefix="team-add"
            />
          )}
          {isEdit && hasRounds && (
            <MissedRoundsEditor
              state={missedRounds.state}
              edit={missedRounds.edit}
              onChange={missedRounds.change}
              onSave={() => void missedRounds.save()}
              saving={missedRounds.saving}
              dirty={missedRounds.dirty}
              entity="team"
              idPrefix="team-edit"
            />
          )}

          {error && <p className="text-sm text-red-500">{error}</p>}

          {/* Buttons */}
          <div className="flex gap-2 pt-2">
            {!isEdit && (
              <Button
                type="button"
                onClick={(e) => handleSubmit(onSubmitAndAddAnother)(e)}
                disabled={loading}
                className="flex-1"
              >
                {loading ? tc("saving") : tc("saveAndAddAnother")}
              </Button>
            )}
            <Button
              type="button"
              onClick={handleSubmit(onSubmitAndClose)}
              disabled={loading}
              variant={isEdit ? "default" : "outline"}
              className="flex-1"
            >
              {loading ? tc("saving") : tc("saveAndClose")}
            </Button>
          </div>
        </form>

        <BlockedActionDialog
          block={blocked.offer?.block ?? null}
          working={blocked.working}
          onAccept={() => void blocked.accept()}
          onCancel={blocked.dismiss}
          onWorkaround={() => undefined}
          actionIds={[]}
        />
        <LateEntryNoticeDialog notice={addedNotice} onClose={closeAddedNotice} />
      </SheetContent>
    </Sheet>
  );
}
