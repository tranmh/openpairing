"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { useForm, type UseFormRegister } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import type { SeasonSquadsJson } from "@/lib/league/squad-route";
import { squadEntryFormSchema, squadSettingsFormSchema, type SquadSettingsFormValues } from "@/lib/validations/lineup";
import {
  confirmParticipation,
  createSquadEntry,
  deleteSquadEntry,
  loadSeasonSquads,
  patchSquadEntry,
  reorderSquad,
  saveSquadSettings,
} from "./squad-api";
import {
  EMPTY_ENTRY_FORM,
  appearancesText,
  clubEntries,
  entryBody,
  entryFormValues,
  movedOrder,
  settingsBody,
  settingsFormValues,
  type SquadEntryFormValues,
  type SquadEntryJson,
} from "./squad-logic";

/**
 * The squad lists of a league season (docs/plans/team-leagues.md, Phase 4;
 * league WTO port, phases 2–3): the season's deadlines, then per club its
 * teams (participation confirmation, the team list's counters: places used
 * of the division's maximum, regulars against the required number) and one
 * list across them in rank order — regular of one club team, reserve of
 * another (SVW WTO § 12 (3)), guest, validity, approval, the appearances
 * this season. A late entry, a change outside the window, a broken
 * team-list rule or a confirmation after the deadline is an explained block
 * the director accepts. Online only (the offline binary carries a read-only
 * snapshot per division).
 */
export function SquadEditor({ seasonId, clubAdminOf }: { seasonId: string; clubAdminOf?: string }) {
  const t = useTranslations("squads");
  const [json, setJson] = useState<SeasonSquadsJson | null>(null);
  const [clubId, setClubId] = useState<string>(clubAdminOf ?? "");
  // Phase 5: a club admin edits its own club's list only — no season
  // settings, no other club, no approvals (its entries wait for the director).
  const clubAdmin = clubAdminOf !== undefined;
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const ids = useId();

  useEffect(() => {
    let live = true;
    void loadSeasonSquads(seasonId, undefined, clubAdminOf).then((r) => {
      if (!live) return;
      if (r.ok) {
        setJson(r.data);
        setClubId((c) => c || r.data.clubs[0]?.id || "");
      } else toast.error(r.error || t("loadFailed"));
    });
    return () => {
      live = false;
    };
  }, [seasonId, t, nonce, clubAdminOf]);

  if (json === null) return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
  const club = json.clubs.find((c) => c.id === clubId) ?? null;

  return (
    <div className="space-y-6">
      {!clubAdmin && <SettingsCard key={JSON.stringify(json.season)} seasonId={seasonId} season={json.season} onSaved={reload} />}
      {json.clubs.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="squads-no-clubs">
          {t("noClubs")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" hidden={clubAdmin}>
            <label htmlFor={`${ids}-club`} className="text-sm font-medium">
              {t("club")}
            </label>
            <select
              id={`${ids}-club`}
              className="h-9 rounded border bg-background px-2 text-sm"
              value={clubId}
              onChange={(e) => setClubId(e.target.value)}
              data-testid="squads-club"
            >
              {json.clubs.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {club && <ClubSquad key={club.id} seasonId={seasonId} json={json} club={club} onChanged={reload} clubAdmin={clubAdmin} />}
        </>
      )}
    </div>
  );
}

function SettingsCard({ seasonId, season, onSaved }: { seasonId: string; season: SeasonSquadsJson["season"]; onSaved: () => void }) {
  const t = useTranslations("squads");
  const ids = useId();
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, isDirty, errors },
  } = useForm<SquadSettingsFormValues>({ resolver: zodResolver(squadSettingsFormSchema), defaultValues: settingsFormValues(season) });

  async function onSubmit(v: SquadSettingsFormValues) {
    const r = await saveSquadSettings(seasonId, settingsBody(v));
    if (!r.ok) {
      toast.error(r.error || t("saveFailed"));
      return;
    }
    toast.success(t("settingsSaved"));
    onSaved();
  }

  const fields: { name: keyof SquadSettingsFormValues; type: "date" | "number" }[] = [
    { name: "squadDeadline", type: "date" },
    { name: "participationDeadline", type: "date" },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("settingsTitle")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" data-testid="squad-settings">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => (
              <div key={f.name} className="space-y-1 text-sm">
                <label htmlFor={`${ids}-${f.name}`} className="font-medium">
                  {t(`settings.${f.name}`)}
                </label>
                <input id={`${ids}-${f.name}`} type={f.type} min={0} className="h-9 w-full rounded border bg-background px-2" {...register(f.name)} />
                <p className="text-xs text-muted-foreground">{t(`settings.${f.name}Help`)}</p>
                {errors[f.name] && <p className="text-xs text-destructive">{errors[f.name]?.message}</p>}
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground" data-testid="squad-settings-division-rules">
            {t("settings.divisionRulesNote")}
          </p>
          <div className="flex justify-end">
            <Button type="submit" disabled={isSubmitting || !isDirty} data-testid="squad-settings-save">
              {t("save")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

type ClubJson = SeasonSquadsJson["clubs"][number];

function ClubSquad({
  seasonId,
  json,
  club,
  onChanged,
  clubAdmin = false,
}: {
  seasonId: string;
  json: SeasonSquadsJson;
  club: ClubJson;
  onChanged: () => void;
  clubAdmin?: boolean;
}) {
  const t = useTranslations("squads");
  const format = useFormat();
  const blocked = useBlockedAction();
  const entries = clubEntries(json, club.id);
  const [editing, setEditing] = useState<SquadEntryJson | "new" | null>(null);

  async function move(id: string, delta: -1 | 1) {
    const order = movedOrder(
      entries.map((e) => e.id),
      id,
      delta,
    );
    if (!order) return;
    const r = await reorderSquad(seasonId, club.id, order);
    if (!r.ok) toast.error(r.error || t("saveFailed"));
    onChanged();
  }

  async function setStatus(e: SquadEntryJson, status: "APPROVED" | "REJECTED" | "PENDING") {
    await blocked.run((acks) => patchSquadEntry(seasonId, e.id, { status }, acks), {
      onSuccess: () => {
        toast.success(t(`statusSet.${status}`));
        onChanged();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  async function remove(e: SquadEntryJson) {
    await blocked.run(() => deleteSquadEntry(seasonId, e.id), {
      onSuccess: () => {
        toast.success(t("deleted"));
        onChanged();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  async function participation(team: ClubJson["teams"][number]) {
    await blocked.run((acks) => confirmParticipation(team.tournamentId, team.id, team.participationConfirmedAt === null, acks), {
      onSuccess: () => {
        toast.success(t("participationSaved"));
        onChanged();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("teamsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm" data-testid="squad-teams">
            {club.teams.map((team) => (
              <li key={team.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {team.name} · {team.divisionName}
                  <TeamListCounters json={json} team={team} />
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-muted-foreground" data-testid="participation-state">
                    {team.participationConfirmedAt
                      ? t("participationConfirmed", { at: format.date(team.participationConfirmedAt) })
                      : t("participationOpen")}
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={() => void participation(team)} data-testid="participation-toggle">
                    {team.participationConfirmedAt ? t("participationWithdraw") : t("participationConfirm")}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">{t("listTitle", { club: club.name })}</CardTitle>
          <Button type="button" size="sm" onClick={() => setEditing("new")} data-testid="squad-add">
            {t("add")}
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="squad-empty">
              {t("empty")}
            </p>
          ) : (
            <table className="w-full text-sm" data-testid="squad-table">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th scope="col" className="py-1 pr-2">{t("rank")}</th>
                  <th scope="col" className="py-1 pr-2">{t("name")}</th>
                  <th scope="col" className="py-1 pr-2">{t("team")}</th>
                  <th scope="col" className="py-1 pr-2">{t("validity")}</th>
                  <th scope="col" className="py-1 pr-2">{t("statusLabel")}</th>
                  <th scope="col" className="py-1 pr-2">{t("appearances")}</th>
                  <th scope="col" className="py-1">
                    <span className="sr-only">{t("actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => (
                  <tr key={e.id} className="border-t align-top" data-testid="squad-row">
                    <td className="py-1 pr-2 font-mono">{e.rank}</td>
                    <td className="py-1 pr-2">
                      {e.name}
                      {e.ratingNational ? <span className="text-muted-foreground"> ({e.ratingNational})</span> : null}
                      {e.isGuest && <span className="ml-1 rounded bg-muted px-1 text-xs">{t("guest")}</span>}
                      {e.lateEntry && <span className="ml-1 rounded bg-muted px-1 text-xs">{t("late")}</span>}
                    </td>
                    <td className="py-1 pr-2" data-testid="squad-team">
                      {e.teamNumber === null && e.reserveTeamNumber === null && t("onNoTeam")}
                      {e.teamNumber !== null && <span className="block">{t("regularOf", { team: e.teamNumber })}</span>}
                      {e.reserveTeamNumber !== null && (
                        <span className="block text-muted-foreground">{t("reserveOf", { team: e.reserveTeamNumber, place: e.reserveRank ?? "–" })}</span>
                      )}
                    </td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {e.validFrom || e.validUntil ? `${e.validFrom?.slice(0, 10) ?? "…"} – ${e.validUntil?.slice(0, 10) ?? "…"}` : "—"}
                    </td>
                    <td className="py-1 pr-2" data-testid="squad-status">
                      {t(`status.${e.status}`)}
                    </td>
                    <td className="py-1 pr-2" title={appearancesText(e.appearances.byTeam)}>
                      {e.appearances.total}
                      {e.appearances.forfeits > 0 && <span className="text-muted-foreground"> {t("forfeits", { count: e.appearances.forfeits })}</span>}
                    </td>
                    <td className="py-1">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button type="button" size="sm" variant="ghost" disabled={i === 0} aria-label={t("moveUp", { name: e.name })} onClick={() => void move(e.id, -1)}>
                          ↑
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={i === entries.length - 1}
                          aria-label={t("moveDown", { name: e.name })}
                          onClick={() => void move(e.id, 1)}
                        >
                          ↓
                        </Button>
                        {!clubAdmin && e.status !== "APPROVED" && (
                          <Button type="button" size="sm" variant="outline" onClick={() => void setStatus(e, "APPROVED")} data-testid="squad-approve">
                            {t("approve")}
                          </Button>
                        )}
                        {!clubAdmin && e.status === "PENDING" && (
                          <Button type="button" size="sm" variant="outline" onClick={() => void setStatus(e, "REJECTED")}>
                            {t("reject")}
                          </Button>
                        )}
                        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(e)}>
                          {t("edit")}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => void remove(e)}>
                          {t("delete")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-lg" data-testid="squad-entry-dialog">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? t("addTitle") : t("editTitle")}</DialogTitle>
          </DialogHeader>
          {editing !== null && (
            <EntryForm
              key={editing === "new" ? "new" : editing.id}
              seasonId={seasonId}
              clubId={club.id}
              clubAdmin={clubAdmin}
              entry={editing === "new" ? null : editing}
              onDone={() => {
                setEditing(null);
                onChanged();
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={blocked.dismiss}
        actionIds={[]}
      />
    </div>
  );
}

function EntryForm({
  seasonId,
  clubId,
  entry,
  onDone,
  clubAdmin = false,
}: {
  seasonId: string;
  clubId: string;
  entry: SquadEntryJson | null;
  onDone: () => void;
  clubAdmin?: boolean;
}) {
  const t = useTranslations("squads");
  const ids = useId();
  const blocked = useBlockedAction();
  const [approve, setApprove] = useState(!clubAdmin);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, errors },
  } = useForm<SquadEntryFormValues>({ resolver: zodResolver(squadEntryFormSchema), defaultValues: entry ? entryFormValues(entry) : EMPTY_ENTRY_FORM });

  async function onSubmit(v: SquadEntryFormValues) {
    const body = entryBody(v);
    const attempt = entry
      ? (acks: string[]) => patchSquadEntry(seasonId, entry.id, body, acks)
      : (acks: string[]) => createSquadEntry(seasonId, { ...body, leagueClubId: clubId, approve }, acks);
    await blocked.run<unknown>(attempt, {
      onSuccess: () => {
        toast.success(entry ? t("saved") : t("added"));
        onDone();
      },
      onError: (res) => toast.error(res.error || t("saveFailed")),
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3 text-sm" data-testid="squad-entry-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field ids={ids} name="name" label={t("name")} register={register} error={errors.name?.message} />
        <Field ids={ids} name="birthDate" label={t("birthDate")} register={register} error={errors.birthDate?.message} />
        <Field ids={ids} name="fideId" label={t("fideId")} register={register} error={errors.fideId?.message} />
        <Field ids={ids} name="nationalId" label={t("nationalId")} register={register} error={errors.nationalId?.message} />
        <Field ids={ids} name="ratingNational" label={t("rating")} register={register} error={errors.ratingNational?.message} inputMode="numeric" />
        <Field ids={ids} name="teamNumber" label={t("teamNumber")} help={t("teamNumberHelp")} register={register} error={errors.teamNumber?.message} inputMode="numeric" />
        <Field
          ids={ids}
          name="reserveTeamNumber"
          label={t("reserveTeamNumber")}
          help={t("reserveTeamNumberHelp")}
          register={register}
          error={errors.reserveTeamNumber?.message}
          inputMode="numeric"
        />
        <Field ids={ids} name="reserveRank" label={t("reserveRank")} help={t("reserveRankHelp")} register={register} error={errors.reserveRank?.message} inputMode="numeric" />
        <Field ids={ids} name="validFrom" label={t("validFrom")} register={register} error={errors.validFrom?.message} type="date" />
        <Field ids={ids} name="validUntil" label={t("validUntil")} register={register} error={errors.validUntil?.message} type="date" />
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" {...register("isGuest")} data-testid="squad-entry-guest" />
        {t("guestLabel")}
      </label>
      {entry && clubAdmin && entry.status !== "PENDING" && (
        <p className="text-muted-foreground" data-testid="squad-entry-reapproval-note">
          {t("clubAdminReapprovalNote")}
        </p>
      )}
      {!entry && !clubAdmin && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} />
          {t("approveNow")}
        </label>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting || blocked.working} data-testid="squad-entry-save">
          {t("save")}
        </Button>
      </div>
      <BlockedActionDialog
        block={blocked.offer?.block ?? null}
        working={blocked.working}
        onAccept={() => void blocked.accept()}
        onCancel={blocked.dismiss}
        onWorkaround={blocked.dismiss}
        actionIds={[]}
      />
    </form>
  );
}

/** A team's list counters: "12 / 16 places · 8 regulars (8 needed)" (SVW WTO § 12 (1)). */
function TeamListCounters({ json, team }: { json: SeasonSquadsJson; team: ClubJson["teams"][number] }) {
  const t = useTranslations("squads");
  const division = json.divisions.find((d) => d.id === team.tournamentId);
  if (!division || team.clubTeamNumber === null) return null;
  const short = team.regulars < division.regularsRequired;
  const long = team.list.length > division.maxSize;
  return (
    <span className="ml-2 text-xs text-muted-foreground" data-testid="team-list-counters">
      <span className={long ? "text-destructive" : undefined}>
        {t("listCount", { count: team.list.length, max: division.maxSize })}
        {division.youthExtraPlaces > 0 && ` ${t("listYouthExtra", { count: division.youthExtraPlaces })}`}
      </span>
      {" · "}
      <span className={short ? "text-destructive" : undefined}>{t("regularsCount", { count: team.regulars, required: division.regularsRequired })}</span>
      {division.started && !division.windowOpen && <span className="ml-1 rounded bg-muted px-1">{t("windowClosed")}</span>}
    </span>
  );
}

function Field({
  ids,
  name,
  label,
  help,
  register,
  error,
  type = "text",
  inputMode,
}: {
  ids: string;
  name: Exclude<keyof SquadEntryFormValues, "isGuest">;
  label: string;
  help?: string;
  register: UseFormRegister<SquadEntryFormValues>;
  error?: string;
  type?: "text" | "date";
  inputMode?: "numeric";
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={`${ids}-${name}`} className="font-medium">
        {label}
      </label>
      <input id={`${ids}-${name}`} type={type} inputMode={inputMode} className="h-9 w-full rounded border bg-background px-2" {...register(name)} data-testid={`squad-entry-${name}`} />
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
