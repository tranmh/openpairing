"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { supportsDoubleElimination } from "@/lib/team/system-options";
import { isSystem } from "@/lib/tournament-types";
import { GROUP_KNOCKOUT_FORM } from "@/lib/wam/game-form";
import type { TournamentFormSectionProps } from "./form-context";
import { help } from "./field-helpers";
import { KoStartFields } from "./ko-start-fields";
import { ClockField } from "./clock-field";
import { MatchSettingsFields } from "@/components/match-format/match-settings";
import { SectionsToggle } from "@/components/match-format/sections-editor";
import { MAX_MATCH_GAMES, SECTION_DEFAULTS, type MatchSection } from "@/lib/match-format/sections";
import { matchSettingsOf, patchMatchSettings } from "./match-fields";
import { ARMAGEDDON_SECONDS } from "@/lib/knockout/armageddon-bid";

/**
 * General tab: knockout bracket settings and the tiebreak playoff config.
 *
 * `koBracketLocked`: a round exists, so the server refuses a change of the
 * bracket shape (format, seeding, games per match, where the players start, the grand final's rematch — 409
 * knockoutConfigLockedAfterRound1). Those fields are disabled with a hint that
 * names the way out instead of failing on save. The
 * third-place match and the tiebreak settings stay editable (the server
 * accepts them). A team bracket (KNOCKOUT_TEAM, or a team knockout stage)
 * shows both too (D3.5): it plays a third-place team match and breaks a
 * level match with tiebreak team matches; its help text says how (every
 * board, Armageddon on board 1, the Berlin count shown for the arbiter's
 * pick).
 *
 * `knockoutStageSystem`: the system of an appended knockout stage of a type
 * that is no knockout type (a WAM / Swiss / round robin → knockout, review
 * finding 5 of the WAM knockout on stages) — its bracket is paired by these
 * settings too, so the section shows, offering what that system offers.
 */
export function GeneralKnockoutSection({
  values,
  setValue,
  register,
  isKnockout,
  isWam,
  tournamentType,
  koBracketLocked = false,
  knockoutStageSystem = null,
}: TournamentFormSectionProps & { koBracketLocked?: boolean; knockoutStageSystem?: string | null }) {
  const t = useTranslations("tournament");
  // The groups of a WAM may play a knockout each: single elimination, by rating.
  const groups = isWam && values.wamGameForm === GROUP_KNOCKOUT_FORM;
  const bracketSystem = isKnockout ? tournamentType : groups ? "KNOCKOUT" : knockoutStageSystem;
  // KNOCKOUT_TEAM is single elimination only (altbach-day FINDING-17).
  const doubleOffered = supportsDoubleElimination(bracketSystem);
  // A team bracket plays its tiebreaks as team matches (src/lib/knockout/team-tiebreak.ts).
  const teamBracket = isSystem(bracketSystem, "KNOCKOUT_TEAM");

  // The players bid for the colours and Black's time: no fixed times then.
  const bidding = !teamBracket && (values.koArmageddonBidding ?? false);

  return (
    <>
      {/* Knockout settings — covers BOTH single- and double-elim AND
          both grand-final modes (SINGLE_FINAL / BRACKET_RESET).
          KNOCKOUT_TEAM hits the same branch but only offers single
          elimination (the schema refuses double elimination for it,
          src/lib/team/system-options.ts). */}
      {bracketSystem && (isKnockout || groups || knockoutStageSystem !== null) && (
        <div style={{ paddingTop: 14, borderTop: "1px solid var(--bg-rule)" }}>
          {!values.isMatch && (
          <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>
            {t("knockoutSettings")}
          </h3>
          )}
          {koBracketLocked && (
            <p className="bg-panel warn" role="note" style={{ padding: "8px 12px", fontSize: "0.8125rem", marginBottom: 12 }}>
              {t("koBracketLockedHint")}
            </p>
          )}
          {values.isMatch ? (
            <MatchSettingsFields value={matchSettingsOf(values)} onChange={(patch) => patchMatchSettings(setValue, patch)} locked={koBracketLocked} />
          ) : (
          <div className="bg-grid-2" style={{ marginBottom: 14 }}>
            {!groups && (
            <>
            <div className="bg-field">
              <label className="bg-label">{t("bracketFormat")}</label>
              <Select
                value={values.koBracketFormat ?? "SINGLE_ELIMINATION"}
                onValueChange={(v) => setValue("koBracketFormat", v as TournamentFormValues["koBracketFormat"])}
                items={{
                  SINGLE_ELIMINATION: t("singleElimination"),
                  ...(doubleOffered ? { DOUBLE_ELIMINATION: t("doubleElimination") } : {}),
                }}
              >
                <SelectTrigger aria-label={t("bracketFormat")} disabled={koBracketLocked || !doubleOffered}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SINGLE_ELIMINATION">{t("singleElimination")}</SelectItem>
                  {doubleOffered && <SelectItem value="DOUBLE_ELIMINATION">{t("doubleElimination")}</SelectItem>}
                </SelectContent>
              </Select>
              {!doubleOffered && help(t("koTeamSingleEliminationHelp"))}
            </div>
            <div className="bg-field">
              <label className="bg-label">{t("seedingMethod")}</label>
              <Select
                value={values.koSeedingMethod ?? "BY_RATING"}
                onValueChange={(v) => setValue("koSeedingMethod", v as TournamentFormValues["koSeedingMethod"])}
                items={{ BY_RATING: t("seedByRating"), RANDOM: t("seedRandom"), MANUAL: t("seedManual") }}
              >
                <SelectTrigger aria-label={t("seedingMethod")} disabled={koBracketLocked}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BY_RATING">{t("seedByRating")}</SelectItem>
                  <SelectItem value="RANDOM">{t("seedRandom")}</SelectItem>
                  <SelectItem value="MANUAL">{t("seedManual")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            </>
            )}
            {!values.matchSections && (
            <div className="bg-field">
              <label htmlFor="koGamesPerMatch" className="bg-label">{t("gamesPerMatch")}</label>
              <input
                id="koGamesPerMatch"
                type="number"
                className="bg-input"
                min={1}
                max={6}
                disabled={koBracketLocked}
                {...register("koGamesPerMatch", { valueAsNumber: true })}
              />
              {help(t("koRoundGamesHint"))}
            </div>
            )}
            <SectionsToggle
              sections={values.matchSections as MatchSection[] | null | undefined}
              onChange={(sections) => setValue("matchSections", sections, { shouldDirty: true })}
              start={[{ ...SECTION_DEFAULTS[values.timeControlType], games: values.koGamesPerMatch || 1 }]}
              disabled={koBracketLocked}
              maxGames={MAX_MATCH_GAMES}
            />
            <div className="bg-field">
              <div style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 24 }}>
                <input
                  id="koPlayAllGames"
                  type="checkbox"
                  checked={values.koPlayAllGames ?? false}
                  onChange={(e) => setValue("koPlayAllGames", e.target.checked, { shouldDirty: true })}
                />
                <label htmlFor="koPlayAllGames" className="bg-label" style={{ marginBottom: 0 }}>
                  {t("koPlayAllGames")}
                </label>
              </div>
              {help(t("koPlayAllGamesHelp"))}
            </div>
            {(groups || values.koBracketFormat === "SINGLE_ELIMINATION") && (
              <div className="bg-field" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 24 }}>
                <input
                  id="koThirdPlaceMatch"
                  type="checkbox"
                  checked={values.koThirdPlaceMatch ?? false}
                  onChange={(e) => setValue("koThirdPlaceMatch", e.target.checked)}
                />
                <label htmlFor="koThirdPlaceMatch" className="bg-label" style={{ marginBottom: 0 }}>
                  {t("thirdPlaceMatch")}
                </label>
              </div>
            )}
            {!groups && values.koBracketFormat === "DOUBLE_ELIMINATION" && (
              <>
              <div className="bg-field" style={{ gridColumn: "1 / -1" }}>
                <KoStartFields values={values} setValue={setValue} disabled={koBracketLocked} />
              </div>
              <div className="bg-field" style={{ gridColumn: "1 / -1" }}>
                <label className="bg-label">{t("grandFinalMode")}</label>
                <Select
                  value={values.koGrandFinalMode ?? "SINGLE_FINAL"}
                  onValueChange={(v) =>
                    setValue("koGrandFinalMode", v as TournamentFormValues["koGrandFinalMode"])
                  }
                  items={{
                    SINGLE_FINAL: t("grandFinalSingle"),
                    BRACKET_RESET: t("grandFinalReset"),
                  }}
                >
                  <SelectTrigger aria-label={t("grandFinalMode")} disabled={koBracketLocked}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="SINGLE_FINAL">{t("grandFinalSingle")}</SelectItem>
                    <SelectItem value="BRACKET_RESET">{t("grandFinalReset")}</SelectItem>
                  </SelectContent>
                </Select>
                {help(
                  values.koGrandFinalMode === "BRACKET_RESET"
                    ? t("grandFinalResetHelp")
                    : t("grandFinalSingleHelp"),
                )}
              </div>
              </>
            )}
          </div>
          )}

          {/* Tiebreak playoff config */}
          {values.koTiebreakPolicy !== "DRAW" && !(values.isMatch && values.koTiebreakPolicy === "MANUAL") && (
          <div style={{ paddingTop: 10 }}>
            <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>
              {t("koTiebreakSettings")}
            </h3>
            {!values.isMatch && (
            <div className="bg-field" style={{ marginBottom: 14 }}>
              <label className="bg-label">{t("koTiebreakPolicy")}</label>
              <Select
                value={values.koTiebreakPolicy ?? "BLITZ_ARMAGEDDON"}
                onValueChange={(v) =>
                  setValue("koTiebreakPolicy", v as TournamentFormValues["koTiebreakPolicy"], {
                    shouldDirty: true,
                  })
                }
                items={{
                  MANUAL: t("koTiebreakPolicy_MANUAL"),
                  ARMAGEDDON: t("koTiebreakPolicy_ARMAGEDDON"),
                  BLITZ_ARMAGEDDON: t("koTiebreakPolicy_BLITZ_ARMAGEDDON"),
                  FIDE_FULL: t("koTiebreakPolicy_FIDE_FULL"),
                }}
              >
                <SelectTrigger aria-label={t("koTiebreakPolicy")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MANUAL">{t("koTiebreakPolicy_MANUAL")}</SelectItem>
                  <SelectItem value="ARMAGEDDON">{t("koTiebreakPolicy_ARMAGEDDON")}</SelectItem>
                  <SelectItem value="BLITZ_ARMAGEDDON">{t("koTiebreakPolicy_BLITZ_ARMAGEDDON")}</SelectItem>
                  <SelectItem value="FIDE_FULL">{t("koTiebreakPolicy_FIDE_FULL")}</SelectItem>
                </SelectContent>
              </Select>
              {help(t("koTiebreakPolicyHelp"))}
              {teamBracket && help(t("koTeamTiedMatchHelp"))}
            </div>
            )}

            {values.koTiebreakPolicy !== "MANUAL" && !teamBracket && (
              <div className="bg-field" style={{ marginBottom: 14 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input
                    id="koArmageddonBidding"
                    type="checkbox"
                    checked={bidding}
                    onChange={(e) => setValue("koArmageddonBidding", e.target.checked, { shouldDirty: true })}
                  />
                  <label htmlFor="koArmageddonBidding" className="bg-label" style={{ marginBottom: 0 }}>
                    {t("koArmageddonBidding")}
                  </label>
                </div>
                {help(t("koArmageddonBiddingHelp"))}
              </div>
            )}
            {values.koTiebreakPolicy !== "MANUAL" && (
              <div className="bg-grid-2">
                {bidding && (
                  <div className="bg-field">
                    <label htmlFor="koArmageddonMaxSeconds" className="bg-label">{t("koArmageddonMaxTime")}</label>
                    <ClockField
                      id="koArmageddonMaxSeconds"
                      seconds={values.koArmageddonMaxSeconds ?? 300}
                      min={ARMAGEDDON_SECONDS.min}
                      max={ARMAGEDDON_SECONDS.max}
                      onChange={(seconds) => setValue("koArmageddonMaxSeconds", seconds, { shouldDirty: true })}
                    />
                    {help(t("koArmageddonMaxTimeHelp"))}
                  </div>
                )}
                {(values.koTiebreakPolicy === "FIDE_FULL") && (
                  <div className="bg-field">
                    <label htmlFor="koTiebreakRapidTime" className="bg-label">{t("koTiebreakRapidTime")}</label>
                    <input id="koTiebreakRapidTime" className="bg-input" {...register("koTiebreakRapidTime")} placeholder="15+10" />
                  </div>
                )}
                {(values.koTiebreakPolicy === "BLITZ_ARMAGEDDON" ||
                  values.koTiebreakPolicy === "FIDE_FULL") && (
                  <div className="bg-field">
                    <label htmlFor="koTiebreakBlitzTime" className="bg-label">{t("koTiebreakBlitzTime")}</label>
                    <input id="koTiebreakBlitzTime" className="bg-input" {...register("koTiebreakBlitzTime")} placeholder="5+3" />
                  </div>
                )}
                {!bidding && (
                <>
                <div className="bg-field">
                  <label htmlFor="koTiebreakArmageddonWhiteTime" className="bg-label">{t("koTiebreakArmageddonWhiteTime")}</label>
                  <input
                    id="koTiebreakArmageddonWhiteTime"
                    className="bg-input"
                    {...register("koTiebreakArmageddonWhiteTime")}
                    placeholder="5+0"
                  />
                  {help(t("koTiebreakArmageddonWhiteHelp"))}
                </div>
                <div className="bg-field">
                  <label htmlFor="koTiebreakArmageddonBlackTime" className="bg-label">{t("koTiebreakArmageddonBlackTime")}</label>
                  <input
                    id="koTiebreakArmageddonBlackTime"
                    className="bg-input"
                    {...register("koTiebreakArmageddonBlackTime")}
                    placeholder="4+0"
                  />
                  {help(t("koTiebreakArmageddonBlackHelp"))}
                </div>
                </>
                )}
              </div>
            )}
          </div>
          )}
        </div>
      )}
    </>
  );
}
