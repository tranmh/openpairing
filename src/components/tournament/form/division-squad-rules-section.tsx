"use client";

import { useTranslations } from "next-intl";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
import { nullableIntOf, squadRulesForm, squadRulesFormText, type SquadRulesForm } from "./division-squad-rules-logic";
import { SQUAD_CHANGE_WINDOW_MODES } from "@/lib/league/squad-rules";

type NumberKey = "maxSize" | "youthExtraPlaces" | "regularsPerTeam" | "maxTeamsPerPlayer" | "guestMax";
type FlagKey = "reserveOnlyHigher" | "lateApproval" | "allowJointTeams" | "jointTeamsPromote";

/**
 * The squad-list rules of a league division (league WTO port, phase 1;
 * `Tournament.leagueSquadRules`, src/lib/league/squad-rules.ts): list size,
 * regulars, lists per player, the change cw, late approval, guests, the
 * top boards and joint teams — each with the SVW WTO paragraph it follows
 * (docs/plans/league-wto-rules.md); the squad writers enforce them.
 */
export function DivisionSquadRulesSection({ values, setValue, errors }: Pick<TournamentFormSectionProps, "values" | "setValue" | "errors">) {
  const tLeague = useTranslations("league");
  const rules = squadRulesForm(values.leagueSquadRules);
  const set = (next: SquadRulesForm) => setValue("leagueSquadRules", squadRulesFormText(next), { shouldDirty: true });

  const numberField = (key: NumberKey, min: number, max: number, placeholder?: string) => (
    <div className="bg-field" key={key}>
      <label htmlFor={`squad-${key}`} className="bg-label">
        {tLeague(`division.squad.${key}`)}
      </label>
      <input
        id={`squad-${key}`}
        type="number"
        min={min}
        max={max}
        step={1}
        className="bg-input"
        placeholder={placeholder}
        value={rules[key] ?? ""}
        onChange={(e) => {
          const n = nullableIntOf(e.target.value);
          // Only the regulars may be empty (= the board count); the others keep a number.
          if (n === null && key !== "regularsPerTeam") return;
          set({ ...rules, [key]: n });
        }}
        data-testid={`division-squad-${key}`}
      />
      {help(tLeague(`division.squad.${key}Help`))}
    </div>
  );

  const flag = (key: FlagKey) => (
    <div className="bg-field" key={key}>
      <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          type="checkbox"
          checked={rules[key]}
          onChange={(e) => set({ ...rules, [key]: e.target.checked })}
          data-testid={`division-squad-${key}`}
        />
        <span>{tLeague(`division.squad.${key}`)}</span>
      </label>
      {help(tLeague(`division.squad.${key}Help`))}
    </div>
  );

  const cw = rules.changeWindow;
  const top = rules.topBoards;

  return (
    <div data-testid="division-squad-rules" style={{ marginTop: 12 }}>
      <h6 className="bg-label" style={{ fontSize: "0.75rem", marginBottom: 6 }}>
        {tLeague("division.squad.title")}
      </h6>
      {help(tLeague("division.squad.intro"))}
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        {numberField("maxSize", 1, 60)}
        {numberField("regularsPerTeam", 1, 30, tLeague("division.squad.regularsBoardCount"))}
        {numberField("maxTeamsPerPlayer", 1, 10)}
      </div>
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        {flag("reserveOnlyHigher")}
        {numberField("guestMax", 0, 30)}
        {flag("lateApproval")}
      </div>
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        {numberField("youthExtraPlaces", 0, 10)}
      </div>
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        <div className="bg-field">
          <label htmlFor="squad-changeWindow-mode" className="bg-label">
            {tLeague("division.squad.changeWindow")}
          </label>
          <select
            id="squad-changeWindow-mode"
            className="bg-input"
            value={cw.mode}
            onChange={(e) => set({ ...rules, changeWindow: { ...cw, mode: e.target.value as typeof cw.mode } })}
            data-testid="division-squad-changeWindow-mode"
          >
            {SQUAD_CHANGE_WINDOW_MODES.map((m) => (
              <option key={m} value={m}>
                {tLeague(`division.squad.changeWindowMode.${m}`)}
              </option>
            ))}
          </select>
          {help(tLeague("division.squad.changeWindowHelp"))}
        </div>
        {cw.mode === "UNTIL_NTH_LAST_ROUND" && (
          <div className="bg-field">
            <label htmlFor="squad-changeWindow-lastRounds" className="bg-label">
              {tLeague("division.squad.lastRounds")}
            </label>
            <input
              id="squad-changeWindow-lastRounds"
              type="number"
              min={1}
              max={30}
              step={1}
              className="bg-input"
              value={cw.lastRounds}
              onChange={(e) => {
                const n = nullableIntOf(e.target.value);
                if (n !== null) set({ ...rules, changeWindow: { ...cw, lastRounds: n } });
              }}
              data-testid="division-squad-changeWindow-lastRounds"
            />
          </div>
        )}
        {(cw.mode === "UNTIL_NTH_LAST_ROUND" || cw.mode === "UNTIL_DATE") && (
          <div className="bg-field">
            <label htmlFor="squad-changeWindow-untilDate" className="bg-label">
              {tLeague("division.squad.untilDate")}
            </label>
            <input
              id="squad-changeWindow-untilDate"
              type="date"
              className="bg-input"
              value={cw.untilDate ?? ""}
              onChange={(e) => set({ ...rules, changeWindow: { ...cw, untilDate: e.target.value || null } })}
              data-testid="division-squad-changeWindow-untilDate"
            />
          </div>
        )}
      </div>
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        <div className="bg-field">
          <label htmlFor="squad-topBoards-count" className="bg-label">
            {tLeague("division.squad.topBoardsCount")}
          </label>
          <input
            id="squad-topBoards-count"
            type="number"
            min={1}
            max={30}
            step={1}
            className="bg-input"
            value={top.count ?? ""}
            onChange={(e) => set({ ...rules, topBoards: { ...top, count: nullableIntOf(e.target.value) } })}
            data-testid="division-squad-topBoards-count"
          />
          {help(tLeague("division.squad.topBoardsHelp"))}
        </div>
        {top.count !== null && (
          <div className="bg-field">
            <label htmlFor="squad-topBoards-pool" className="bg-label">
              {tLeague("division.squad.topBoardsPool")}
            </label>
            <input
              id="squad-topBoards-pool"
              type="number"
              min={1}
              max={60}
              step={1}
              className="bg-input"
              value={top.pool}
              onChange={(e) => {
                const n = nullableIntOf(e.target.value);
                if (n !== null) set({ ...rules, topBoards: { ...top, pool: n } });
              }}
              data-testid="division-squad-topBoards-pool"
            />
          </div>
        )}
      </div>
      <div className="bg-grid-3" style={{ marginTop: 8 }}>
        {flag("allowJointTeams")}
        {rules.allowJointTeams && flag("jointTeamsPromote")}
      </div>
      {errMsg(errors.leagueSquadRules?.message)}
    </div>
  );
}
