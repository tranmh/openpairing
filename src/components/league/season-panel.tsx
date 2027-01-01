"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "./confirm-dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import { useBlockedAction } from "@/components/blocks/use-blocked-action";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { applyRegulationPreset, saveDivision } from "./league-api";
import { REGULATION_PRESETS, REGULATION_PRESET_IDS, type RegulationPresetId } from "@/lib/league/regulation-presets";
import { hasLeagueTableZones } from "@/lib/tournament-types";
import type { TournamentType } from "@/generated/prisma/enums";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { divisionEditorSchema, type DivisionEditorInput, type DivisionEditorValues } from "@/lib/validations/league";
import { ligenplanRows, parentChoices, type SeasonDivision } from "./season-logic";
import { RolloverDialog } from "./rollover-dialog";
import { SeasonCalendarDialog } from "./match-facts/season-calendar-dialog";

interface Props {
  season: { id: string; name: string; seasonLabel: string | null };
  divisions: SeasonDivision[];
  previousSeason: { id: string; name: string } | null;
  nextSeason: { id: string; name: string } | null;
}

/**
 * The Ligenplan of a league season (team leagues, docs/plans/team-leagues.md,
 * Phase 2): its divisions by level with their promotion / relegation slots
 * and the division above, editable in place; the way to the club directory
 * and to the next season (the rollover).
 */
export function SeasonPanel({ season, divisions, previousSeason, nextSeason }: Props) {
  const t = useTranslations("league");
  const rows = ligenplanRows(divisions);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <Card data-testid="season-panel">
      <CardHeader>
        <CardTitle>
          {t("ligenplan.title")}
          {season.seasonLabel ? ` · ${season.seasonLabel}` : ""}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("ligenplan.intro")}</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {previousSeason && (
            <Link href={`/events/${previousSeason.id}/edit`} className="hover:underline">
              ← {t("ligenplan.previousSeason", { name: previousSeason.name })}
            </Link>
          )}
          {nextSeason && (
            <Link href={`/events/${nextSeason.id}/edit`} className="hover:underline" data-testid="next-season-link">
              {t("ligenplan.nextSeason", { name: nextSeason.name })} →
            </Link>
          )}
          <Link href="/public/clubs?view=groups" className="hover:underline">
            {t("ligenplan.clubsLink")}
          </Link>
          {divisions.length > 0 && (
            <Link href={`/league/seasons/${season.id}/squads`} className="hover:underline" data-testid="squads-link">
              {t("ligenplan.squadsLink")}
            </Link>
          )}
          {divisions.length > 0 && <SeasonCalendarDialog seasonId={season.id} />}
        </div>

        {divisions.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="ligenplan-empty">
            {t("ligenplan.empty")}
          </p>
        ) : (
          rows.map((level) => (
            <section key={level.level ?? "none"} aria-labelledby={`level-${level.level ?? "none"}`}>
              <h3 id={`level-${level.level ?? "none"}`} className="mb-2 text-sm font-semibold">
                {level.level === null ? t("ligenplan.noLevel") : t("ligenplan.level", { level: level.level })}
              </h3>
              <ul className="divide-y rounded-md border">
                {level.divisions.map((d) =>
                  editing === d.id ? (
                    <DivisionEditor
                      key={d.id}
                      division={d}
                      choices={parentChoices(divisions, d.id)}
                      playoffChoices={divisions.filter((o) => o.id !== d.id)}
                      onDone={() => setEditing(null)}
                    />
                  ) : (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid="division-row">
                      <div className="min-w-0">
                        <Link href={`/tournaments/${d.id}`} className="block truncate text-sm font-medium hover:underline">
                          {d.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {t("ligenplan.teams", { count: d.teamCount })}
                          {" · "}
                          {t("ligenplan.slots", { up: d.promotionSlots ?? 0, down: d.relegationSlots ?? 0 })}
                          {d.parentName ? ` · ${t("ligenplan.below", { name: d.parentName })}` : ""}
                        </div>
                      </div>
                      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(d.id)}>
                        {t("ligenplan.edit")}
                      </Button>
                    </li>
                  ),
                )}
              </ul>
            </section>
          ))
        )}

        {!nextSeason && divisions.length > 0 && <RolloverDialog season={season} />}
      </CardContent>
    </Card>
  );
}

function DivisionEditor({
  division,
  choices,
  playoffChoices,
  onDone,
}: {
  division: SeasonDivision & { parentName: string | null };
  choices: SeasonDivision[];
  /** Phase 2b: the season's other divisions (a play-off is a small table or a team knockout). */
  playoffChoices: SeasonDivision[];
  onDone: () => void;
}) {
  const t = useTranslations("league");
  const tc = useTranslations("common");
  const router = useRouter();
  const ids = useId();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<DivisionEditorInput, unknown, DivisionEditorValues>({
    resolver: zodResolver(divisionEditorSchema) as never,
    defaultValues: {
      leagueLevel: division.leagueLevel?.toString() ?? "",
      promotionSlots: division.promotionSlots?.toString() ?? "",
      relegationSlots: division.relegationSlots?.toString() ?? "",
      parentDivisionId: division.parentDivisionId ?? "",
      playoffDivisionId: division.playoffDivisionId ?? "",
    },
  });

  async function onSubmit(values: DivisionEditorValues) {
    const r = await saveDivision(division.id, values);
    if (!r.ok) {
      toast.error(r.error || t("ligenplan.saveFailed"));
      return;
    }
    toast.success(t("ligenplan.saved"));
    onDone();
    router.refresh();
  }

  const numberField = (field: "leagueLevel" | "promotionSlots" | "relegationSlots", min: number, max: number) => (
    <label className="text-xs" htmlFor={`${ids}-${field}`}>
      {t(`division.${field}`)}
      <input
        id={`${ids}-${field}`}
        className="bg-input"
        inputMode="numeric"
        aria-invalid={errors[field] ? true : undefined}
        aria-describedby={errors[field] ? `${ids}-${field}-error` : undefined}
        {...register(field)}
      />
      {errors[field] && (
        <small id={`${ids}-${field}-error`} role="alert" style={{ color: "var(--bg-err)" }} data-testid={`division-editor-${field}-error`}>
          {t("ligenplan.invalidNumber", { min, max })}
        </small>
      )}
    </label>
  );

  return (
    <li className="p-3" data-testid="division-editor">
      <form className="space-y-3" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="text-sm font-medium">{division.name}</div>
        <div className="grid gap-3 sm:grid-cols-4">
          {numberField("leagueLevel", 1, 20)}
          {numberField("promotionSlots", 0, 50)}
          {numberField("relegationSlots", 0, 50)}
          <label className="text-xs" htmlFor={`${ids}-parent`}>
            {t("division.parentDivision")}
            <select id={`${ids}-parent`} className="bg-input" {...register("parentDivisionId")}>
              <option value="">{t("division.noParent")}</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs" htmlFor={`${ids}-playoff`}>
            {t("division.playoffDivision")}
            <select id={`${ids}-playoff`} className="bg-input" {...register("playoffDivisionId")} data-testid="division-editor-playoff">
              <option value="">{t("division.noPlayoff")}</option>
              {playoffChoices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={isSubmitting}>
            {isSubmitting ? tc("saving") : tc("save")}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={onDone}>
            {tc("cancel")}
          </Button>
        </div>
      </form>
      {hasLeagueTableZones(division.type as TournamentType) && <RegulationPresetPicker divisionId={division.id} />}
    </li>
  );
}

/**
 * Apply a league regulation preset (Phase 2b, src/lib/league/regulation-presets.ts):
 * the division's scoring, regulation options and tiebreak order together,
 * after a confirmation naming what it replaces. A preset the regulation in
 * force was not checked against says so in its help text.
 */
function RegulationPresetPicker({ divisionId }: { divisionId: string }) {
  const t = useTranslations("league");
  const router = useRouter();
  const ids = useId();
  const [preset, setPreset] = useState<RegulationPresetId | "">("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  // Rounds with results / a bye reset: explained blocks the director accepts (review finding 15).
  const blockedAction = useBlockedAction();

  async function apply() {
    if (!preset) return;
    setConfirming(false);
    setBusy(true);
    await blockedAction.run((acks) => applyRegulationPreset(divisionId, preset, acks), {
      onSuccess: () => {
        toast.success(t("regulationPresets.applied"));
        router.refresh();
      },
      onError: (r) => {
        toast.error(r.error || t("regulationPresets.failed"));
      },
    });
    setBusy(false);
  }

  return (
    <div className="mt-3 space-y-1 border-t pt-3" data-testid="regulation-preset-picker">
      <label className="text-xs" htmlFor={`${ids}-preset`}>
        {t("regulationPresets.label")}
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          id={`${ids}-preset`}
          className="bg-input"
          value={preset}
          onChange={(e) => setPreset(e.target.value as RegulationPresetId | "")}
          data-testid="regulation-preset-select"
        >
          <option value="">{t("regulationPresets.choose")}</option>
          {REGULATION_PRESET_IDS.map((id) => (
            <option key={id} value={id}>
              {REGULATION_PRESETS[id].verified
                ? t(`regulationPresets.${id}.name`)
                : t("regulationPresets.optionUnverified", { name: t(`regulationPresets.${id}.name`) })}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!preset || busy || blockedAction.working}
          onClick={() => setConfirming(true)}
          data-testid="regulation-preset-apply"
        >
          {t("regulationPresets.apply")}
        </Button>
      </div>
      {preset && (
        <p className="text-xs text-muted-foreground" data-testid="regulation-preset-help">
          {!REGULATION_PRESETS[preset].verified && (
            <Badge variant="outline" className="me-1" data-testid="regulation-preset-unverified">
              {t("regulationPresets.unverified")}
            </Badge>
          )}
          {t(`regulationPresets.${preset}.help`)}
        </p>
      )}
      {preset && (
        <ConfirmDialog
          open={confirming}
          title={t("regulationPresets.confirmTitle")}
          description={t("regulationPresets.confirm", { name: t(`regulationPresets.${preset}.name`) })}
          confirmLabel={t("regulationPresets.apply")}
          busy={busy}
          onConfirm={() => void apply()}
          onCancel={() => setConfirming(false)}
          testId="regulation-preset-confirm"
        />
      )}
      <BlockedActionDialog
        block={blockedAction.offer?.block ?? null}
        working={blockedAction.working}
        onAccept={() => void blockedAction.accept()}
        onCancel={blockedAction.dismiss}
        onWorkaround={blockedAction.dismiss}
        actionIds={[]}
      />
    </div>
  );
}
