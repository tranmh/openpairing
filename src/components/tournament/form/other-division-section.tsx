"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
import { lineupRulesForm, lineupRulesText } from "./lineup-rules-logic";
import { DivisionSquadRulesSection } from "./division-squad-rules-section";
import { LINEUP_VIOLATION_MODES, SWITCHABLE_LINEUP_RULES } from "@/lib/league/lineup-rules";
import { isSystem } from "@/lib/tournament-types";
import { ROUND_ROBIN_LAST_ROUNDS, ROUND_ROBIN_RETURN_LEGS } from "@/lib/pairing/round-robin";

type DivisionNumberField = "leagueLevel" | "promotionSlots" | "relegationSlots" | "relegationMax" | "leagueStrikeWithdrawnPercent" | "targetSize";
type MatchPointField = "leagueMatchPointsWin" | "leagueMatchPointsDraw" | "leagueMatchPointsLoss" | "leagueMatchPointsForfeitLoss";
type RegulationFlag = "leagueOutcomeHalfBoards" | "leagueWithdrawnLast" | "leagueForfeitDeduction" | "leagueDeductionTitle" | "promotionPlayoff" | "relegationPlayoff";

const asNullableNumber = (v: unknown) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

const asNullableInt = (v: unknown) => {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** The default threshold of the struck-matches rule (SVW WTO § 8 (2)). */
const DEFAULT_STRIKE_PERCENT = 50;

/**
 * Other tab: the division settings of a team tournament in a league season
 * (docs/plans/team-leagues.md, Phase 2) — its level, how many teams go up and
 * down (the zone markers of the standings, the season rollover), and the
 * regulation option of a withdrawn team's struck matches. Team types only;
 * the division above is chosen in the season's Ligenplan (it needs the other
 * divisions of the season).
 *
 * Phase 2b (league regulations): the play-off places, the size of the
 * division next season, the division's own match points (match-point
 * systems; `TeamScoringSettings`, src/lib/team/bye-points.ts) or the
 * Bundesliga's half-the-boards outcome, withdrawn teams last and the
 * SVW § 15 (6) deduction. A regulation preset sets these with the tiebreak
 * order in one click (the Ligenplan); the play-off division is chosen there.
 *
 * Phase 3 (match dates, postponement): the schedule options of a team round
 * robin (swap home and away, the last two rounds, a mirrored return leg —
 * they apply when the schedule is generated) and the postponement rules of
 * every team division (only to an earlier date, N days' notice).
 *
 * Phase 4 (squad lists, lineups): league mode — each match's boards come
 * from the two lineups, checked against the club's squad list — and the
 * division's lineup rules (each switchable, the minimum players and the
 * forfeit cap). League mode cannot change after round 1.
 *
 * League WTO port, phase 1: the SVW WTO is every division's default (help
 * texts cite the paragraph): the relegation maximum (§ 11 (1a)), the
 * lock-in and guests per match (§ 12 (3), § 17 (2)), what a captain's breach
 * does, the postponement limits of § 14 (6), the report mode (§ 13 (1) e)
 * and the squad-list rules (§ 12; `DivisionSquadRulesSection`).
 */
export function OtherDivisionSection({ values, setValue, register, errors, isTeam, isKnockout }: TournamentFormSectionProps) {
  const tLeague = useTranslations("league");
  if (!isTeam) return null;

  const numberField = (field: DivisionNumberField, min: number, max: number) => (
    <div className="bg-field">
      <label htmlFor={field} className="bg-label">
        {tLeague(`division.${field}`)}
      </label>
      <input
        id={field}
        type="number"
        min={min}
        max={max}
        step={1}
        className="bg-input"
        {...register(field, { setValueAs: asNullableInt })}
      />
      {errMsg(errors[field]?.message)}
      {help(tLeague(`division.${field}Help`))}
    </div>
  );

  // The WTO's minimum players is half the boards (league WTO port, phase 4).
  const boards = typeof values.boardCount === "number" ? values.boardCount : null;
  const rules = lineupRulesForm(values.leagueLineupRules, boards);
  const setRules = (next: typeof rules) => setValue("leagueLineupRules", lineupRulesText(next, boards), { shouldDirty: true });

  const strike = values.leagueStrikeWithdrawnPercent ?? null;
  const matchPointSystem = values.pairingsAccordingTo !== "GAME_POINTS_1_HALF_0";

  const flag = (field: RegulationFlag) => (
    <div className="bg-field" key={field}>
      <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          type="checkbox"
          checked={Boolean(values[field])}
          onChange={(e) => setValue(field, e.target.checked, { shouldDirty: true })}
          data-testid={`division-${field}`}
        />
        <span>{tLeague(`division.${field}`)}</span>
      </label>
      {help(tLeague(`division.${field}Help`))}
    </div>
  );

  const matchPointField = (field: MatchPointField) => (
    <div className="bg-field" key={field}>
      <label htmlFor={field} className="bg-label">
        {tLeague(`division.${field}`)}
      </label>
      <input
        id={field}
        type="number"
        min={-10}
        max={10}
        step={0.5}
        className="bg-input"
        placeholder={tLeague("division.matchPointsDefault")}
        {...register(field, { setValueAs: asNullableNumber })}
      />
      {errMsg(errors[field]?.message)}
    </div>
  );

  return (
    <div style={{ marginBottom: 18 }} data-testid="division-section">
      <h5 className="bg-label" style={{ fontSize: "0.8125rem", marginBottom: 8 }}>
        {tLeague("division.title")}
      </h5>
      {help(tLeague("division.intro"))}
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        {numberField("leagueLevel", 1, 20)}
        {/* A cup (team knockout) has no table: no promotion or relegation zones. */}
        {!isKnockout && numberField("promotionSlots", 0, 50)}
        {!isKnockout && numberField("relegationSlots", 0, 50)}
        {!isKnockout && numberField("relegationMax", 0, 50)}
      </div>
      {!isKnockout && (
        <div className="bg-field" style={{ marginTop: 12 }}>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={strike !== null}
              onChange={(e) =>
                setValue("leagueStrikeWithdrawnPercent", e.target.checked ? DEFAULT_STRIKE_PERCENT : null, { shouldDirty: true })
              }
              data-testid="strike-withdrawn-toggle"
            />
            <span>{tLeague("division.strikeWithdrawn")}</span>
          </label>
          {strike !== null && numberField("leagueStrikeWithdrawnPercent", 1, 100)}
          {help(tLeague("division.strikeWithdrawnHelp"))}
        </div>
      )}
      <div data-testid="division-schedule" style={{ marginTop: 12 }}>
        <h6 className="bg-label" style={{ fontSize: "0.75rem", marginBottom: 6 }}>
          {tLeague("division.scheduleTitle")}
        </h6>
        {isSystem(values.type, "RR_TEAM") && (
          <>
            {help(tLeague("division.scheduleIntro"))}
            <div className="bg-grid-3" style={{ marginTop: 8 }}>
              <div className="bg-field">
                <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={Boolean(values.scheduleSwapHomeAway)}
                    onChange={(e) => setValue("scheduleSwapHomeAway", e.target.checked, { shouldDirty: true })}
                    data-testid="division-scheduleSwapHomeAway"
                  />
                  <span>{tLeague("division.scheduleSwapHomeAway")}</span>
                </label>
              </div>
              <div className="bg-field">
                <label htmlFor="scheduleLastRounds" className="bg-label">
                  {tLeague("division.scheduleLastRounds")}
                </label>
                <select id="scheduleLastRounds" className="bg-input" {...register("scheduleLastRounds")}>
                  {ROUND_ROBIN_LAST_ROUNDS.map((v) => (
                    <option key={v} value={v}>
                      {tLeague(`division.lastRounds.${v}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="bg-field">
                <label htmlFor="scheduleReturnLeg" className="bg-label">
                  {tLeague("division.scheduleReturnLeg")}
                </label>
                <select id="scheduleReturnLeg" className="bg-input" {...register("scheduleReturnLeg")}>
                  {ROUND_ROBIN_RETURN_LEGS.map((v) => (
                    <option key={v} value={v}>
                      {tLeague(`division.returnLeg.${v}`)}
                    </option>
                  ))}
                </select>
                {errMsg(errors.scheduleReturnLeg?.message)}
              </div>
            </div>
            {errMsg(errors.scheduleLastRounds?.message)}
          </>
        )}
        <div className="bg-grid-3" style={{ marginTop: 8 }}>
          <div className="bg-field">
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={Boolean(values.postponeOnlyEarlier)}
                onChange={(e) => setValue("postponeOnlyEarlier", e.target.checked, { shouldDirty: true })}
                data-testid="division-postponeOnlyEarlier"
              />
              <span>{tLeague("division.postponeOnlyEarlier")}</span>
            </label>
          </div>
          <div className="bg-field">
            <label htmlFor="postponeNoticeDays" className="bg-label">
              {tLeague("division.postponeNoticeDays")}
            </label>
            <input
              id="postponeNoticeDays"
              type="number"
              min={0}
              max={365}
              step={1}
              className="bg-input"
              {...register("postponeNoticeDays", { setValueAs: asNullableInt })}
            />
            {errMsg(errors.postponeNoticeDays?.message)}
          </div>
        </div>
        <div className="bg-grid-3" style={{ marginTop: 8 }}>
          {(["postponeLastRound", "postponePastNextRound"] as const).map((key) => (
            <div className="bg-field" key={key}>
              <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={rules[key]}
                  onChange={(e) => setRules({ ...rules, [key]: e.target.checked })}
                  data-testid={`division-lineup-${key}`}
                />
                <span>{tLeague(`division.lineup.${key}`)}</span>
              </label>
              {help(tLeague(`division.lineup.${key}Help`))}
            </div>
          ))}
        </div>
        {help(tLeague("division.postponeHelp"))}
      </div>
      <div data-testid="division-lineups" style={{ marginTop: 12 }}>
        <h6 className="bg-label" style={{ fontSize: "0.75rem", marginBottom: 6 }}>
          {tLeague("division.lineupsTitle")}
        </h6>
        <div className="bg-field">
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={Boolean(values.leagueLineups)}
              onChange={(e) => setValue("leagueLineups", e.target.checked, { shouldDirty: true })}
              data-testid="division-leagueLineups"
            />
            <span>{tLeague("division.leagueLineups")}</span>
          </label>
          {help(tLeague("division.leagueLineupsHelp"))}
        </div>
        {values.leagueLineups && (
          <>
            <div className="bg-grid-3" style={{ marginTop: 8 }}>
              {SWITCHABLE_LINEUP_RULES.map((rule) => (
                <div className="bg-field" key={rule}>
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={rules.enabled[rule]}
                      onChange={(e) => setRules({ ...rules, enabled: { ...rules.enabled, [rule]: e.target.checked } })}
                      data-testid={`division-lineupRule-${rule}`}
                    />
                    <span>{tLeague(`division.lineupRule.${rule}`)}</span>
                  </label>
                </div>
              ))}
            </div>
            <div className="bg-grid-3" style={{ marginTop: 8 }}>
              {(["minPlayers", "forfeitCap", "lockInAppearances", "guestsPerMatch"] as const).map((field) => (
                <div className="bg-field" key={field}>
                  <label htmlFor={`lineup-${field}`} className="bg-label">
                    {tLeague(`division.lineup.${field}`)}
                  </label>
                  <input
                    id={`lineup-${field}`}
                    type="number"
                    min={0}
                    max={30}
                    step={1}
                    className="bg-input"
                    value={rules[field] ?? ""}
                    onChange={(e) => setRules({ ...rules, [field]: asNullableInt(e.target.value) })}
                    data-testid={`division-lineup-${field}`}
                  />
                  {help(tLeague(`division.lineup.${field}Help`))}
                </div>
              ))}
              <div className="bg-field">
                <label htmlFor="lineup-violations" className="bg-label">
                  {tLeague("division.lineup.violations")}
                </label>
                <select
                  id="lineup-violations"
                  className="bg-input"
                  value={rules.violations}
                  onChange={(e) => setRules({ ...rules, violations: e.target.value as typeof rules.violations })}
                  data-testid="division-lineup-violations"
                >
                  {LINEUP_VIOLATION_MODES.map((v) => (
                    <option key={v} value={v}>
                      {tLeague(`division.lineup.violationMode.${v}`)}
                    </option>
                  ))}
                </select>
                {help(tLeague("division.lineup.violationsHelp"))}
              </div>
              <div className="bg-field">
                <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="checkbox"
                    checked={rules.weekendIsOneDay}
                    onChange={(e) => setRules({ ...rules, weekendIsOneDay: e.target.checked })}
                    data-testid="division-lineup-weekendIsOneDay"
                  />
                  <span>{tLeague("division.lineup.weekendIsOneDay")}</span>
                </label>
                {help(tLeague("division.lineup.weekendIsOneDayHelp"))}
              </div>
            </div>
            {errMsg(errors.leagueLineupRules?.message)}
            {help(tLeague("division.lineupRulesHelp"))}
            <div data-testid="division-report" style={{ marginTop: 12 }}>
              <h6 className="bg-label" style={{ fontSize: "0.75rem", marginBottom: 6 }}>
                {tLeague("division.reportTitle")}
              </h6>
              <div className="bg-grid-3">
                <div className="bg-field">
                  <label htmlFor="leagueReportEntrySide" className="bg-label">
                    {tLeague("division.leagueReportEntrySide")}
                  </label>
                  <select id="leagueReportEntrySide" className="bg-input" {...register("leagueReportEntrySide")} data-testid="division-leagueReportEntrySide">
                    {(["EITHER", "HOME"] as const).map((v) => (
                      <option key={v} value={v}>
                        {tLeague(`division.reportEntrySide.${v}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="bg-field">
                  <label htmlFor="leagueReportMode" className="bg-label">
                    {tLeague("division.leagueReportMode")}
                  </label>
                  <select id="leagueReportMode" className="bg-input" {...register("leagueReportMode")} data-testid="division-leagueReportMode">
                    {(["DIRECT", "CONFIRM", "DIRECTOR"] as const).map((v) => (
                      <option key={v} value={v}>
                        {tLeague(`division.reportMode.${v}`)}
                      </option>
                    ))}
                  </select>
                  {help(tLeague("division.leagueReportModeHelp"))}
                </div>
                <div className="bg-field">
                  <label htmlFor="leagueEntryWindowHours" className="bg-label">
                    {tLeague("division.leagueEntryWindowHours")}
                  </label>
                  <input
                    id="leagueEntryWindowHours"
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    className="bg-input"
                    data-testid="division-leagueEntryWindowHours"
                    {...register("leagueEntryWindowHours", { setValueAs: asNullableInt })}
                  />
                  {errMsg(errors.leagueEntryWindowHours?.message)}
                </div>
              </div>
              <div className="bg-grid-3" style={{ marginTop: 8 }}>
                <div className="bg-field">
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={Boolean(values.leagueReleaseLineups)}
                      onChange={(e) => setValue("leagueReleaseLineups", e.target.checked, { shouldDirty: true })}
                      data-testid="division-leagueReleaseLineups"
                    />
                    <span>{tLeague("division.leagueReleaseLineups")}</span>
                  </label>
                </div>
                <div className="bg-field">
                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={values.leagueReleaseResults !== false}
                      onChange={(e) => setValue("leagueReleaseResults", e.target.checked, { shouldDirty: true })}
                      data-testid="division-leagueReleaseResults"
                    />
                    <span>{tLeague("division.leagueReleaseResults")}</span>
                  </label>
                </div>
              </div>
              {help(tLeague("division.reportHelp"))}
            </div>
          </>
        )}
      </div>
      <DivisionSquadRulesSection values={values} setValue={setValue} errors={errors} />
      <div data-testid="division-stats" style={{ marginTop: 12 }}>
        <h6 className="bg-label" style={{ fontSize: "0.75rem", marginBottom: 6 }}>
          {tLeague("division.statsTitle")}
        </h6>
        <div className="bg-grid-3">
          <div className="bg-field">
            <label htmlFor="leagueStatsMinGames" className="bg-label">
              {tLeague("division.leagueStatsMinGames")}
            </label>
            <input
              id="leagueStatsMinGames"
              type="number"
              min={1}
              max={100}
              step={1}
              className="bg-input"
              data-testid="division-leagueStatsMinGames"
              {...register("leagueStatsMinGames", { setValueAs: asNullableInt })}
            />
            {errMsg(errors.leagueStatsMinGames?.message)}
          </div>
        </div>
        {help(tLeague("division.statsHelp"))}
      </div>
      {!isKnockout && (
        <div data-testid="division-regulation" style={{ marginTop: 12 }}>
          <h6 className="bg-label" style={{ fontSize: "0.75rem", marginBottom: 6 }}>
            {tLeague("division.regulationTitle")}
          </h6>
          {help(tLeague("division.regulationIntro"))}
          <div className="bg-grid-3" style={{ marginTop: 8 }}>
            {flag("promotionPlayoff")}
            {flag("relegationPlayoff")}
            {numberField("targetSize", 2, 100)}
          </div>
          <div className="bg-grid-3" style={{ marginTop: 8 }}>
            {flag("leagueWithdrawnLast")}
            {flag("leagueForfeitDeduction")}
            {values.leagueForfeitDeduction && flag("leagueDeductionTitle")}
            {matchPointSystem && flag("leagueOutcomeHalfBoards")}
          </div>
          {matchPointSystem && (
            <>
              <div className="bg-grid-3" style={{ marginTop: 8 }} data-testid="division-match-points">
                {matchPointField("leagueMatchPointsWin")}
                {matchPointField("leagueMatchPointsDraw")}
                {matchPointField("leagueMatchPointsLoss")}
                {matchPointField("leagueMatchPointsForfeitLoss")}
              </div>
              {help(tLeague("division.matchPointsHelp"))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
