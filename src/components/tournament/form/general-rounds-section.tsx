"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isRoundRobinSystem, isSystem } from "@/lib/tournament-types";
import { rrModesFor, type RrMode } from "@/lib/team/system-options";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
import { CyclesField } from "./cycles-field";
import { WamGameFormField } from "./wam-game-form-field";
import { AgeClassesField } from "./age-classes-field";

/** General tab: rounds / round-robin mode / dates, age groups, board count. */
export function GeneralRoundsSection({
  values,
  setValue,
  register,
  errors,
  tournamentType,
  isTeam,
  isWam,
  isKnockout,
  rrAuto,
  entrantCount,
  roundsPaired = false,
}: TournamentFormSectionProps & { entrantCount?: number | null; roundsPaired?: boolean }) {
  const t = useTranslations("tournament");
  const tRr = useTranslations("rrModeType");
  const tSortOrder = useTranslations("sortOrder");
  const individualModes = rrModesFor(tournamentType).includes("scheveningen");

  return (
    <>
      {/* Rounds / Dates */}
      <div className="bg-grid-3" style={{ marginBottom: 14 }}>
        <div className="bg-field">
          <label htmlFor="rounds" className="bg-label">{t("roundsLabel")}</label>
          {isKnockout || isWam ? (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", paddingTop: 8 }}>
              {t(isWam ? "wamGameFormHelp" : "roundsDetermined")}
            </p>
          ) : rrAuto ? (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", paddingTop: 8 }}>
              {t("roundsDetermined")}{(values.replays ?? 1) > 1 ? ` (${values.replays} ${t("cycles")})` : ""}
            </p>
          ) : (
            <>
              <input id="rounds" type="number" className="bg-input" {...register("rounds", { valueAsNumber: true })} />
              {errMsg(errors.rounds?.message)}
            </>
          )}
        </div>
        {isRoundRobinSystem(tournamentType) && (
          <div className="bg-field">
            <label className="bg-label">{t("rrMode")}</label>
            <Select
              value={values.rrMode ?? "standard"}
              onValueChange={(v) => setValue("rrMode", v as RrMode)}
              items={{
                standard: tRr("STANDARD"),
                ...(individualModes ? { scheveningen: tRr("SCHEVENINGEN"), simultaneous: tRr("SIMULTANEOUS") } : {}),
                manual: tRr("MANUAL"),
              }}
            >
              <SelectTrigger aria-label={t("rrMode")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="standard">{tRr("STANDARD")}</SelectItem>
                {/* RR_TEAM: standard and manual only (altbach-day FINDING-18). */}
                {individualModes && <SelectItem value="scheveningen">{tRr("SCHEVENINGEN")}</SelectItem>}
                {individualModes && <SelectItem value="simultaneous">{tRr("SIMULTANEOUS")}</SelectItem>}
                <SelectItem value="manual">{tRr("MANUAL")}</SelectItem>
              </SelectContent>
            </Select>
            {help(individualModes ? t("rrModeHelp") : t("rrModeTeamHelp"))}
          </div>
        )}
        {rrAuto && (
          <div className="bg-field">
            <label className="bg-label">{t("playerSortOrder")}</label>
            <Select
              value={values.rrSortOrder ?? "rank"}
              onValueChange={(v) => setValue("rrSortOrder", v as "rank" | "rating" | "random")}
              items={{ rank: tSortOrder("ENTERED"), rating: tSortOrder("BY_RATING"), random: tSortOrder("RANDOM") }}
            >
              <SelectTrigger aria-label={t("playerSortOrder")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rank">{tSortOrder("ENTERED")}</SelectItem>
                <SelectItem value="rating">{tSortOrder("BY_RATING")}</SelectItem>
                <SelectItem value="random">{tSortOrder("RANDOM")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        {rrAuto && <CyclesField value={values.replays ?? 1} entrants={values.rrMode === "standard" || !values.rrMode ? entrantCount : null} onChange={(n) => setValue("replays", n, { shouldDirty: true })} />}
        <div className="bg-field">
          <label htmlFor="dateFrom" className="bg-label">{t("dateFrom")}</label>
          <input id="dateFrom" type="date" className="bg-input" {...register("dateFrom")} />
          {errMsg(errors.dateFrom?.message)}
        </div>
        <div className="bg-field">
          <label htmlFor="dateTo" className="bg-label">{t("dateTo")}</label>
          <input id="dateTo" type="date" className="bg-input" {...register("dateTo")} />
          {errMsg(errors.dateTo?.message)}
        </div>
      </div>

      {/* Age classes (chip picker over the same ageGroups string) + cutoff date */}
      <AgeClassesField values={values} setValue={setValue} register={register} errors={errors} />

      {/* Board count for teams */}
      {(isTeam || isWam || isSystem(tournamentType, "KNOCKOUT_TEAM")) && (
        <div className="bg-field" style={{ marginBottom: 14 }}>
          <label htmlFor="boardCount" className="bg-label">{isWam ? t("wamGroupSize") : t("numberOfBoards")}</label>
          <input id="boardCount" type="number" className="bg-input" {...register("boardCount", { valueAsNumber: true })} />
        </div>
      )}
      {isWam && <WamGameFormField value={values.wamGameForm ?? "ROUND_ROBIN"} disabled={roundsPaired} onChange={(form) => setValue("wamGameForm", form, { shouldDirty: true })} />}
    </>
  );
}
