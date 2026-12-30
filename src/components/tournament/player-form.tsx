"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  playerFormSchema,
  type PlayerFormValues,
  playerDefaults,
  PLAYER_REMARK_MAX_LENGTH,
} from "@/lib/validations/player";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";
import { PlayerSearchModal } from "./player-search-modal";
import {
  FideModeBreakGlassDialog,
  isFideModeLocked,
} from "./fide-mode-break-glass-dialog";
import { apiFetch } from "@/lib/client/api-fetch";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import type { BlockPayload } from "@/components/blocks/blocks-logic";
import { createPlayer } from "./late-entry-api";
import { noticeOf } from "./late-entry-logic";
import { LateEntryNoticeDialog, LateEntrySection, MissedRoundsEditor } from "./late-entry-section";
import { useLateEntry } from "./use-late-entry";
import { WamGroupField } from "./wam-group-field";
import { useMissedRoundsEditor } from "./use-missed-rounds-editor";

interface Player {
  id: string;
  startingRank: number;
  name: string;
  title: string | null | undefined;
  ratingNational: number;
  ratingInternational: number;
  fideId: string | null | undefined;
  nationalId: string | null | undefined;
  birthDate: string | null | undefined;
  federation: string | null | undefined;
  sex: string | null | undefined;
  club: string | null | undefined;
  clubNumber: number | null | undefined;
  klassenstufe: string | null | undefined;
  kFactor: number | null | undefined;
  group: string | null | undefined;
  type: string | null | undefined;
  pointsAdd: number | null | undefined;
  boardNumberPair?: number | null;
  publicRemark?: string | null;
  staffRemark?: string | null;
  ratingNationalAtStart?: number | null;
  ratingInternationalAtStart?: number | null;
}

interface PlayerFormProps {
  tournamentId: string;
  tournamentType?: string;
  /** School tournament: surfaces the Klassenstufe field and relabels the
   *  club input as "Verein / Schule". */
  isSchoolTournament?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPlayer: Player | null;
  onSaved: () => void;
  addedKeys?: Set<string>;
  /** True when at least one non-PENDING round exists. Drives the
   *  "tournament-start DWZ stays frozen" info banner above the rating fields. */
  hasRounds?: boolean;
  /** Tournament's preferred FIDE rating list (`tournament.fideRatingType`).
   *  Forwarded to `<PlayerSearchModal>` so the picker defaults its type filter
   *  to this and stores the correct FIDE flavour into `ratingInternational`. */
  fideRatingType?: string;
}

export function PlayerForm({
  tournamentId,
  tournamentType,
  isSchoolTournament = false,
  open,
  onOpenChange,
  editingPlayer,
  onSaved,
  addedKeys,
  hasRounds = false,
  fideRatingType,
}: PlayerFormProps) {
  const t = useTranslations("player");
  const tc = useTranslations("common");
  const tf = useTranslations("fideMode");
  const tps = useTranslations("playerSearch");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // FIDE-mode break-glass: form values of an edit answered 409 +
  // FIDE_MODE_LOCKED (rating/title change after round 1), held until the
  // arbiter confirms (re-send with breakGlass: true) or cancels.
  const [breakGlassPending, setBreakGlassPending] =
    useState<PlayerFormValues | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const isEdit = !!editingPlayer;
  // The frozen atStart snapshot survives deleting all rounds; keep the freeze
  // banner + re-freeze escape hatch visible in that state too.
  const hasFrozenAtStart =
    (editingPlayer?.ratingNationalAtStart ?? 0) > 0 ||
    (editingPlayer?.ratingInternationalAtStart ?? 0) > 0;
  const showFreezeControls = isEdit && (hasRounds || hasFrozenAtStart);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    setValue,
    watch,
    getValues,
  } = useForm<PlayerFormValues>({
    resolver: zodResolver(playerFormSchema) as never,
    defaultValues: playerDefaults,
  });

  // Late entry (docs/plans/arbiter-flexibility.md, Phase 4). Adding after the
  // start: what that means (missed rounds, or why the player is not paired)
  // is loaded when the sheet opens; editing: the player's missed rounds. A
  // refusal with an explanation opens the BlockedActionDialog; a notice the
  // add answered is shown in its own dialog — the player was added.
  const blocked = useBlockedAction();
  const lateEntry = useLateEntry(tournamentId, "player", open && !isEdit);
  const lateWamGroups = (!isEdit && lateEntry.info?.wamGroups) || [];
  const missedRounds = useMissedRoundsEditor(
    tournamentId,
    "player",
    editingPlayer?.id ?? null,
    open && isEdit && hasRounds,
    blocked,
  );
  const [addedNotice, setAddedNotice] = useState<BlockPayload | null>(null);
  const [closeAfterNotice, setCloseAfterNotice] = useState(false);

  // Reset the form whenever the dialog opens. Without `open` in the deps,
  // reopening the dialog with editingPlayer still null (e.g. adding a second
  // unknown player back-to-back) would not re-run this effect, leaving the
  // previous birthdate / name / etc. lingering in the form state.
  useEffect(() => {
    if (!open) return;
    if (editingPlayer) {
      reset({
        name: editingPlayer.name,
        title: editingPlayer.title ?? undefined,
        ratingNational: editingPlayer.ratingNational,
        ratingInternational: editingPlayer.ratingInternational,
        fideId: editingPlayer.fideId ?? undefined,
        nationalId: editingPlayer.nationalId ?? undefined,
        birthDate: editingPlayer.birthDate
          ? new Date(editingPlayer.birthDate).toISOString().split("T")[0]
          : undefined,
        federation: editingPlayer.federation ?? undefined,
        sex: editingPlayer.sex ?? undefined,
        club: editingPlayer.club ?? undefined,
        clubNumber: editingPlayer.clubNumber ?? undefined,
        klassenstufe: editingPlayer.klassenstufe ?? undefined,
        kFactor: editingPlayer.kFactor ?? undefined,
        group: editingPlayer.group ?? undefined,
        type: editingPlayer.type ?? undefined,
        pointsAdd: editingPlayer.pointsAdd ?? undefined,
        // null, not undefined: an emptied field has to clear the stored board.
        boardNumberPair: editingPlayer.boardNumberPair ?? null,
        publicRemark: editingPlayer.publicRemark ?? undefined,
        staffRemark: editingPlayer.staffRemark ?? undefined,
      });
    } else {
      reset(playerDefaults);
    }
  }, [open, editingPlayer, reset]);

  /** Saves the player; returns "locked" when the edit hit the FIDE-mode hard
   *  lock (409 + FIDE_MODE_LOCKED — rating/title change after round 1) so the
   *  caller can open the break-glass confirmation instead of erroring. */
  async function savePlayer(
    data: PlayerFormValues,
    breakGlass = false,
  ): Promise<"saved" | "locked"> {
    const url = isEdit
      ? `/api/tournaments/${tournamentId}/players/${editingPlayer!.id}`
      : `/api/tournaments/${tournamentId}/players`;
    const method = isEdit ? "PUT" : "POST";

    const response = await apiFetch(url, {
      method,
      body: breakGlass ? { ...data, breakGlass: true } : data,
      parse: "none",
      errorBody: "strict",
    });

    if (!response.ok) {
      if (isFideModeLocked(response.body)) return "locked";
      throw new Error(response.error || t("failedToSave"));
    }
    return "saved";
  }

  async function onSubmitAndClose(data: PlayerFormValues, breakGlass = false) {
    setLoading(true);
    setError(null);
    try {
      if ((await savePlayer(data, breakGlass)) === "locked") {
        setBreakGlassPending(data);
        return;
      }
      onSaved();
      onOpenChange(false);
      reset(playerDefaults);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("failedToSave"));
    } finally {
      setLoading(false);
    }
  }

  /**
   * Adds the player with the missed rounds chosen in the sheet. A 409 with an
   * explained block (FIDE mode) opens the BlockedActionDialog, whose accept
   * resends with the acknowledgement. A notice in the answer is shown before
   * the sheet closes ("save & close") or while it stays open ("save & add
   * another").
   */
  async function addPlayer(data: PlayerFormValues, another: boolean) {
    setLoading(true);
    setError(null);
    try {
      await blocked.run((acks) => createPlayer(tournamentId, data, lateEntry.body(), acks), {
        onSuccess: (created) => afterAdd(noticeOf(created), another),
        onError: (res) => setError(res.error || t("failedToSave")),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("failedToSave"));
    } finally {
      setLoading(false);
    }
  }

  function afterAdd(notice: BlockPayload | null, another: boolean) {
    onSaved();
    reset(playerDefaults);
    lateEntry.resetSelection();
    if (notice) {
      setAddedNotice(notice);
      setCloseAfterNotice(!another);
      return;
    }
    if (another) {
      // Focus name field for next entry
      setTimeout(() => nameRef.current?.focus(), 100);
    } else {
      onOpenChange(false);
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

  function handleSearchSelect(data: Partial<PlayerFormValues>) {
    // Add mode: the picked entry IS the player, so start from defaults.
    // Link mode: the form already describes a real player — merge the picked
    // identity onto the current values so fields the picker doesn't know
    // about (klassenstufe, group, pointsAdd, clubNumber, refreezeAtStart)
    // survive.
    reset(isEdit ? { ...getValues(), ...data } : { ...playerDefaults, ...data });
    setSearchOpen(false);
  }

  async function handleSearchInsert(data: Partial<PlayerFormValues>) {
    const playerData = { ...playerDefaults, ...data };
    const response = await apiFetch(`/api/tournaments/${tournamentId}/players`, {
      method: "POST",
      body: playerData,
      parse: "none",
      errorBody: "strict",
    });
    if (!response.ok) {
      throw new Error(response.error || t("failedToSave"));
    }
    onSaved();
  }

  const { ref: nameRegRef, ...nameRegRest } = register("name");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{isEdit ? t("editPlayer") : t("addPlayer")}</SheetTitle>
          <SheetDescription>
            {isEdit ? t("updateDetails") : t("enterDetails")}
          </SheetDescription>
        </SheetHeader>

        <form className="space-y-6 p-4">
          {/* The picker is available while EDITING too: that is the only way
              to attach an already-imported player (e.g. from TRF, with no
              nationalId) to the rating database without deleting and
              re-adding them. In edit mode it fills identity fields only —
              ratings need the explicit opt-in inside the modal. */}
          <div className="space-y-1">
            <Button
              type="button"
              variant="outline"
              className="w-full border-dashed"
              onClick={() => setSearchOpen(true)}
            >
              {isEdit ? t("linkToRatingList") : t("searchRatingList")}
            </Button>
            {isEdit && (
              <p className="text-xs text-muted-foreground">
                {tps("linkModeHint")}
              </p>
            )}
          </div>
          <PlayerSearchModal
            open={searchOpen}
            onOpenChange={setSearchOpen}
            onSelect={handleSearchSelect}
            onInsert={isEdit ? undefined : handleSearchInsert}
            addedKeys={addedKeys}
            fideRatingType={fideRatingType}
            initialNameQuery={isEdit ? editingPlayer!.name : undefined}
            linkMode={isEdit}
          />

          {/* Identity */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-medium uppercase text-muted-foreground">
              {t("identity")}
            </legend>
            <div className="grid grid-cols-[1fr_80px] gap-3">
              <div className="space-y-1">
                <Label htmlFor="name">{t("nameRequired")}</Label>
                <Input
                  id="name"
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
                <Label htmlFor="title">{tc("title")}</Label>
                <Input id="title" placeholder="GM" {...register("title")} />
              </div>
            </div>
          </fieldset>

          {/* Ratings */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-medium uppercase text-muted-foreground">
              {t("ratings")}
            </legend>
            {showFreezeControls && (
              <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                {tc("ratingFrozenForPairing")}
              </p>
            )}
            {showFreezeControls && (
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <input
                    id="refreezeAtStart"
                    type="checkbox"
                    {...register("refreezeAtStart")}
                  />
                  <Label htmlFor="refreezeAtStart" className="mb-0">
                    {t("refreezeAtStart")}
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("refreezeAtStartHelp")}
                </p>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ratingNational">{t("natRating")}</Label>
                <Input
                  id="ratingNational"
                  type="number"
                  {...register("ratingNational", { valueAsNumber: true })}
                />
                {errors.ratingNational && <p className="text-xs text-red-500">{errors.ratingNational.message}</p>}
              </div>
              <div className="space-y-1">
                <Label htmlFor="ratingInternational">{t("intRating")}</Label>
                <Input
                  id="ratingInternational"
                  type="number"
                  {...register("ratingInternational", { valueAsNumber: true })}
                />
                {errors.ratingInternational && <p className="text-xs text-red-500">{errors.ratingInternational.message}</p>}
              </div>
              <div className="space-y-1">
                <Label htmlFor="kFactor">{t("kFactor")}</Label>
                <Input
                  id="kFactor"
                  type="number"
                  {...register("kFactor", { setValueAs: (v: string) => v === "" ? undefined : Number(v) })}
                />
              </div>
            </div>
            {isSystem(tournamentType, "WAM") && (
              <div className="space-y-1">
                <Label htmlFor="pointsAdd">{t("jokerPoints")}</Label>
                <Input
                  id="pointsAdd"
                  type="number"
                  min={0}
                  {...register("pointsAdd", { setValueAs: (v: string) => v === "" ? undefined : Number(v) })}
                />
              </div>
            )}
          </fieldset>

          {/* IDs & Federation */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-medium uppercase text-muted-foreground">
              {t("idsAndFederation")}
            </legend>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="fideId">{t("fideId")}</Label>
                <Input id="fideId" {...register("fideId")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="nationalId">{t("nationalId")}</Label>
                <Input id="nationalId" {...register("nationalId")} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="federation">{tc("federation")}</Label>
                <Input id="federation" placeholder={t("fedPlaceholder")} {...register("federation")} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="club">
                  {isSchoolTournament ? t("clubOrSchool") : tc("club")}
                </Label>
                <Input id="club" {...register("club")} />
              </div>
            </div>
          </fieldset>

          {/* Personal */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-medium uppercase text-muted-foreground">
              {t("personal")}
            </legend>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label htmlFor="birthDate">{t("birthDate")}</Label>
                <Input
                  id="birthDate"
                  type="text"
                  inputMode="numeric"
                  placeholder={t("birthDatePlaceholder")}
                  {...register("birthDate")}
                />
                {errors.birthDate ? (
                  <p className="text-xs text-red-500">{errors.birthDate.message}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("birthDateHint")}</p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="sex">{t("sex")}</Label>
                <Select
                  value={watch("sex") || ""}
                  onValueChange={(v) => setValue("sex", v || undefined)}
                  items={{ M: t("male"), F: t("female") }}
                >
                  <SelectTrigger id="sex" aria-label={t("sex")}>
                    <SelectValue placeholder="—" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="M">{t("male")}</SelectItem>
                    <SelectItem value="F">{t("female")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {lateWamGroups.length > 0 ? (
                // A late entrant of a WAM with groups: which one they join (F-A5).
                <WamGroupField
                  id="group"
                  groups={lateWamGroups}
                  value={watch("group") ?? ""}
                  onChange={(g) => setValue("group", g || undefined)}
                />
              ) : (
                <div className="space-y-1">
                  <Label htmlFor="group">{t("group")}</Label>
                  <Input id="group" {...register("group")} />
                </div>
              )}
            </div>
            {tournamentType !== undefined && !isTeamSystem(tournamentType) && (
              <div className="space-y-1">
                <Label htmlFor="boardNumberPair">{t("fixedBoard")}</Label>
                <Input
                  id="boardNumberPair"
                  type="number"
                  min={1}
                  max={9999}
                  inputMode="numeric"
                  className="w-28"
                  aria-describedby="boardNumberPair-hint"
                  {...register("boardNumberPair", {
                    setValueAs: (v: string | number | null) => (v === "" || v === null || v === undefined ? null : Number(v)),
                  })}
                />
                <p id="boardNumberPair-hint" className="text-xs text-muted-foreground">{t("fixedBoardHint")}</p>
                {errors.boardNumberPair && <p className="text-xs text-red-500">{errors.boardNumberPair.message}</p>}
              </div>
            )}
            {isSchoolTournament && (
              <div className="space-y-1">
                <Label htmlFor="klassenstufe">{t("klassenstufe")}</Label>
                <Input id="klassenstufe" {...register("klassenstufe")} />
              </div>
            )}
          </fieldset>

          {/* Remarks: the public one shows on the public player list / page and
              the start lists; the staff one only to the tournament staff. */}
          <fieldset className="space-y-3">
            <legend className="text-xs font-medium uppercase text-muted-foreground">
              {t("remarks")}
            </legend>
            <div className="space-y-1">
              <Label htmlFor="publicRemark">{t("publicRemark")}</Label>
              <Textarea
                id="publicRemark"
                rows={2}
                maxLength={PLAYER_REMARK_MAX_LENGTH}
                aria-describedby="publicRemark-hint"
                {...register("publicRemark")}
              />
              <p id="publicRemark-hint" className="text-xs text-muted-foreground">{t("publicRemarkHint")}</p>
              {errors.publicRemark && <p className="text-sm text-red-500">{errors.publicRemark.message}</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="staffRemark">{t("staffRemark")}</Label>
              <Textarea
                id="staffRemark"
                rows={2}
                maxLength={PLAYER_REMARK_MAX_LENGTH}
                aria-describedby="staffRemark-hint"
                {...register("staffRemark")}
              />
              <p id="staffRemark-hint" className="text-xs text-muted-foreground">{t("staffRemarkHint")}</p>
              {errors.staffRemark && <p className="text-sm text-red-500">{errors.staffRemark.message}</p>}
            </div>
          </fieldset>

          {/* Late entry: missed rounds / notice (add), missed rounds (edit). */}
          {!isEdit && (
            <LateEntrySection
              info={lateEntry.info}
              selection={lateEntry.selection}
              onChoose={lateEntry.choose}
              idPrefix="player-add"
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
              idPrefix="player-edit"
            />
          )}

          {error && (
            <p className="text-sm text-red-500">{error}</p>
          )}

          {/* Buttons: they wrap when the labels do not fit side by side
              (the German ones on a phone, altbach-day FINDING-43). */}
          <div className="flex flex-wrap gap-2 pt-2">
            {!isEdit && (
              <Button
                type="button"
                onClick={handleSubmit((data) => addPlayer(data, true))}
                disabled={loading}
                className="grow basis-auto"
              >
                {loading ? tc("saving") : tc("saveAndAddAnother")}
              </Button>
            )}
            <Button
              type="button"
              onClick={handleSubmit((data) => (isEdit ? onSubmitAndClose(data) : addPlayer(data, false)))}
              disabled={loading}
              variant={isEdit ? "default" : "outline"}
              className="grow basis-auto"
            >
              {loading ? tc("saving") : tc("saveAndClose")}
            </Button>
          </div>
        </form>

        {/* FIDE-mode break-glass: confirming re-sends the same player edit
            with breakGlass: true, permanently revoking FIDE mode server-side.
            The sheet stays open so a cancel keeps the pending values. */}
        <FideModeBreakGlassDialog
          open={breakGlassPending !== null}
          onOpenChange={(o) => {
            if (!o) setBreakGlassPending(null);
          }}
          actionDescription={tf("blockedRatingTitleEdit")}
          onConfirm={() => {
            const pending = breakGlassPending;
            setBreakGlassPending(null);
            if (pending) void onSubmitAndClose(pending, true);
          }}
        />

        {/* Explained blocks of the add (FIDE mode) and of the missed-rounds
            save; the notice an add answered (the player was added). */}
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
