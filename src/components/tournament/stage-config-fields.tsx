"use client";

/**
 * Per-system configuration fields, shared by the create-tournament wizard's
 * format step and the multi-stage pipeline builder's stage cards
 * (docs/plans/multi-stage-pipeline.md §UI: "existing per-type config blocks
 * extracted into shared `stage-config-fields.tsx`").
 *
 * The two surfaces need the SAME controls over DIFFERENT storage:
 *
 * - the wizard writes tournament columns (`rrMode`, `koBracketFormat`, …) into
 *   its React-Hook-Form state,
 * - a builder card writes a `Stage.config` JSON blob validated by
 *   `stageConfigSchema` (src/lib/validations/stage.ts), whose field names are a
 *   deliberate subset with the `ko`/`rr` prefixes dropped (`bracketFormat`,
 *   `doubleRound`, …).
 *
 * So these components are **controlled and storage-agnostic**: `values` in,
 * `onChange(patch)` out, and a `show` map picking which fields the surface
 * offers (the wizard shows the tournament-level round-robin trio
 * mode/sortOrder/cycles; a stage card shows groupCount/doubleRound instead —
 * a stage's round-robin config has no `rrMode`, that is a tournament-wide
 * policy).
 *
 * DOM-identity contract: extracting these blocks out of tournament-wizard.tsx
 * changed no markup. `__tests__/wizard-dom-pin.test.tsx` snapshots the wizard's
 * format step for all seven tournament types; those snapshots were written
 * before the extraction and must never be updated by it. That is why the JSX
 * below keeps the wizard's exact class names, inline styles, element order and
 * `id` attributes (`idPrefix` defaults to `""`, so the wizard's ids stay
 * literally `koGamesPerMatch` / `koThirdPlaceMatch`), and why the games-per-match
 * input takes raw input props instead of a value/onChange pair — the wizard
 * passes `register("koGamesPerMatch", { valueAsNumber: true })` there and RHF's
 * `name`/handlers must land on the element in the same position as before.
 *
 * F-B3 (altbach-day follow-up) is the one deliberate markup change since: every
 * select trigger carries `aria-label` with its visible label's text, because the
 * `<label className="bg-label">` above it names nothing (axe: button-name).
 */

import type { InputHTMLAttributes, ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { StageConfig } from "@/lib/validations/stage";
import { patchKnockoutConfig, patchRoundRobinConfig } from "./stage-builder-model";

/** Muted help line — the same markup as `help()` in form/field-helpers.tsx. */
function help(text: string) {
  return (
    <small style={{ color: "var(--bg-muted)", fontSize: 11, marginTop: 4 }}>{text}</small>
  );
}

// ─── Round robin ──────────────────────────────────────────────────────────

export interface RoundRobinFieldValues {
  /** Tournament-level (wizard only). */
  mode?: "standard" | "scheveningen" | "simultaneous" | "manual";
  /** Tournament-level (wizard only). */
  sortOrder?: "rank" | "rating" | "random";
  /** Tournament-level (wizard only). */
  cycles?: number;
  /** Stage-level (builder only) — number of round-robin groups, 2..26. */
  groupCount?: number;
  /** Stage-level (builder only). */
  doubleRound?: boolean;
}

export interface RoundRobinConfigFieldsProps {
  values: RoundRobinFieldValues;
  onChange: (patch: RoundRobinFieldValues) => void;
  /**
   * Which fields this surface offers. Omitted fields render nothing at all —
   * that is what keeps the wizard's markup unchanged while a stage card shows a
   * different subset.
   */
  show: {
    mode?: boolean;
    sortOrder?: boolean;
    cycles?: boolean;
    groupCount?: boolean;
    doubleRound?: boolean;
  };
  /** Prefix for `id`/`htmlFor` so several cards can coexist without duplicate ids. */
  idPrefix?: string;
  /**
   * RR_TEAM: the mode offers standard and manual only (altbach-day
   * FINDING-18, src/lib/team/system-options.ts).
   */
  teamVariant?: boolean;
}

export function RoundRobinConfigFields({
  values,
  onChange,
  show,
  idPrefix = "",
  teamVariant = false,
}: RoundRobinConfigFieldsProps) {
  const t = useTranslations("tournament");
  const tRr = useTranslations("rrModeType");
  const tSortOrder = useTranslations("sortOrder");
  const tCycle = useTranslations("cycleType");
  const tStages = useTranslations("stages");

  const mode = values.mode ?? "standard";

  return (
    <div className="bg-grid-3" style={{ marginBottom: 14 }}>
      {show.mode && (
        <div className="bg-field">
          <label className="bg-label">{t("rrMode")}</label>
          <Select
            value={mode}
            onValueChange={(v) => onChange({ mode: v as RoundRobinFieldValues["mode"] })}
            items={
              teamVariant
                ? { standard: tRr("STANDARD"), manual: tRr("MANUAL") }
                : { standard: tRr("STANDARD"), scheveningen: tRr("SCHEVENINGEN"), simultaneous: tRr("SIMULTANEOUS"), manual: tRr("MANUAL") }
            }
          >
            <SelectTrigger aria-label={t("rrMode")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="standard">{tRr("STANDARD")}</SelectItem>
              {!teamVariant && <SelectItem value="scheveningen">{tRr("SCHEVENINGEN")}</SelectItem>}
              {!teamVariant && <SelectItem value="simultaneous">{tRr("SIMULTANEOUS")}</SelectItem>}
              <SelectItem value="manual">{tRr("MANUAL")}</SelectItem>
            </SelectContent>
          </Select>
          {teamVariant && help(t("rrModeTeamHelp"))}
        </div>
      )}
      {show.sortOrder && mode !== "manual" && (
        <div className="bg-field">
          <label className="bg-label">{t("playerSortOrder")}</label>
          <Select
            value={values.sortOrder ?? "rank"}
            onValueChange={(v) => onChange({ sortOrder: v as RoundRobinFieldValues["sortOrder"] })}
            items={{ rank: tSortOrder("ENTERED"), rating: tSortOrder("BY_RATING"), random: tSortOrder("RANDOM") }}
          >
            <SelectTrigger aria-label={t("playerSortOrder")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="rank">{tSortOrder("ENTERED")}</SelectItem>
              <SelectItem value="rating">{tSortOrder("BY_RATING")}</SelectItem>
              <SelectItem value="random">{tSortOrder("RANDOM")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {show.cycles && mode !== "manual" && (
        <div className="bg-field">
          <label className="bg-label">{t("cycles")}</label>
          <Select
            value={String(values.cycles ?? 1)}
            onValueChange={(v) => onChange({ cycles: Number(v) })}
            items={{ "1": tCycle("single"), "2": tCycle("double"), "3": tCycle("triple"), "4": tCycle("quadruple") }}
          >
            <SelectTrigger aria-label={t("cycles")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1">{tCycle("single")}</SelectItem>
              <SelectItem value="2">{tCycle("double")}</SelectItem>
              <SelectItem value="3">{tCycle("triple")}</SelectItem>
              <SelectItem value="4">{tCycle("quadruple")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {show.groupCount && (
        <div className="bg-field">
          <label htmlFor={`${idPrefix}groupCount`} className="bg-label">
            {tStages("builder.groupCount")}
          </label>
          <input
            id={`${idPrefix}groupCount`}
            type="number"
            min={1}
            max={26}
            className="bg-input"
            style={{ maxWidth: 160 }}
            value={values.groupCount ?? 1}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10);
              // 1 group is "ungrouped" in Stage.config terms (groupCountSchema
              // starts at 2) — the builder stores `undefined` for it rather than
              // a `groupCount: 1` the API would reject.
              onChange({ groupCount: Number.isNaN(n) || n <= 1 ? undefined : n });
            }}
          />
          {help(tStages("builder.groupCountHelp"))}
        </div>
      )}
      {show.doubleRound && (
        <div className="bg-field" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 24 }}>
          <input
            id={`${idPrefix}doubleRound`}
            type="checkbox"
            checked={values.doubleRound ?? false}
            onChange={(e) => onChange({ doubleRound: e.target.checked })}
          />
          <label htmlFor={`${idPrefix}doubleRound`} className="bg-label" style={{ marginBottom: 0 }}>
            {tStages("builder.doubleRound")}
          </label>
        </div>
      )}
    </div>
  );
}

// ─── Knockout ─────────────────────────────────────────────────────────────

export interface KnockoutFieldValues {
  bracketFormat?: "SINGLE_ELIMINATION" | "DOUBLE_ELIMINATION";
  /** Tournament-level (wizard only) — a stage inherits the tournament's seeding. */
  seedingMethod?: "BY_RATING" | "RANDOM" | "MANUAL";
  thirdPlaceMatch?: boolean;
  grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET";
}

export interface KnockoutConfigFieldsProps {
  values: KnockoutFieldValues;
  onChange: (patch: KnockoutFieldValues) => void;
  /** Team knockout is single-elimination only (src/lib/knockout/CLAUDE.md). */
  teamVariant: boolean;
  show?: { seedingMethod?: boolean; gamesPerMatch?: boolean };
  /**
   * Raw props for the games-per-match input. The wizard passes RHF's
   * `register("koGamesPerMatch", { valueAsNumber: true })` (hence not a
   * value/onChange pair); a builder card omits the field entirely, because
   * games per match is a tournament-wide setting, not per stage.
   */
  gamesPerMatchInputProps?: InputHTMLAttributes<HTMLInputElement>;
  /** Rendered after the last field, inside the grid (wizard: tiebreak-defaults note). */
  footer?: ReactNode;
  idPrefix?: string;
}

export function KnockoutConfigFields({
  values,
  onChange,
  teamVariant,
  show,
  gamesPerMatchInputProps,
  footer,
  idPrefix = "",
}: KnockoutConfigFieldsProps) {
  const t = useTranslations("tournament");

  const bracketFormat = values.bracketFormat ?? "SINGLE_ELIMINATION";

  return (
    <div className="bg-grid-2" style={{ marginBottom: 14 }}>
      <div className="bg-field">
        <label className="bg-label">{t("bracketFormat")}</label>
        <Select
          value={bracketFormat}
          onValueChange={(v) => onChange({ bracketFormat: v as KnockoutFieldValues["bracketFormat"] })}
          items={
            teamVariant
              ? { SINGLE_ELIMINATION: t("singleElimination") }
              : { SINGLE_ELIMINATION: t("singleElimination"), DOUBLE_ELIMINATION: t("doubleElimination") }
          }
        >
          <SelectTrigger aria-label={t("bracketFormat")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="SINGLE_ELIMINATION">{t("singleElimination")}</SelectItem>
            {/* Double-elim is team-KO-forbidden per domain rules. */}
            {!teamVariant && (
              <SelectItem value="DOUBLE_ELIMINATION">{t("doubleElimination")}</SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      {show?.seedingMethod && (
        <div className="bg-field">
          <label className="bg-label">{t("seedingMethod")}</label>
          <Select
            value={values.seedingMethod ?? "BY_RATING"}
            onValueChange={(v) => onChange({ seedingMethod: v as KnockoutFieldValues["seedingMethod"] })}
            items={{ BY_RATING: t("seedByRating"), RANDOM: t("seedRandom"), MANUAL: t("seedManual") }}
          >
            <SelectTrigger aria-label={t("seedingMethod")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="BY_RATING">{t("seedByRating")}</SelectItem>
              <SelectItem value="RANDOM">{t("seedRandom")}</SelectItem>
              <SelectItem value="MANUAL">{t("seedManual")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {show?.gamesPerMatch && (
        <div className="bg-field">
          <label htmlFor={`${idPrefix}koGamesPerMatch`} className="bg-label">{t("gamesPerMatch")}</label>
          <input
            id={`${idPrefix}koGamesPerMatch`}
            type="number"
            min={1}
            max={6}
            className="bg-input"
            style={{ maxWidth: 160 }}
            {...gamesPerMatchInputProps}
          />
        </div>
      )}
      {/* A team bracket plays its third-place match as a team match (D3.5). */}
      {bracketFormat === "SINGLE_ELIMINATION" && (
        <div className="bg-field" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 24 }}>
          <input
            id={`${idPrefix}koThirdPlaceMatch`}
            type="checkbox"
            checked={values.thirdPlaceMatch ?? false}
            onChange={(e) => onChange({ thirdPlaceMatch: e.target.checked })}
          />
          <label htmlFor={`${idPrefix}koThirdPlaceMatch`} className="bg-label" style={{ marginBottom: 0 }}>
            {t("thirdPlaceMatch")}
          </label>
        </div>
      )}
      {bracketFormat === "DOUBLE_ELIMINATION" && !teamVariant && (
        <div className="bg-field" style={{ gridColumn: "1 / -1" }}>
          <label className="bg-label">{t("grandFinalMode")}</label>
          <Select
            value={values.grandFinalMode ?? "SINGLE_FINAL"}
            onValueChange={(v) => onChange({ grandFinalMode: v as KnockoutFieldValues["grandFinalMode"] })}
            items={{ SINGLE_FINAL: t("grandFinalSingle"), BRACKET_RESET: t("grandFinalReset") }}
          >
            <SelectTrigger aria-label={t("grandFinalMode")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="SINGLE_FINAL">{t("grandFinalSingle")}</SelectItem>
              <SelectItem value="BRACKET_RESET">{t("grandFinalReset")}</SelectItem>
            </SelectContent>
          </Select>
          {help(
            values.grandFinalMode === "BRACKET_RESET"
              ? t("grandFinalResetHelp")
              : t("grandFinalSingleHelp"),
          )}
        </div>
      )}
      {footer}
    </div>
  );
}

// ─── Swiss ────────────────────────────────────────────────────────────────

export interface SwissFieldValues {
  pairingEngine?: "BBP_PAIRINGS" | "JAVAFO";
  pairingAlgorithm?: "DUTCH" | "BURSTEIN";
  accelerationType?: "NONE" | "BAKU" | "STANDARD";
  initialColor?: "AUTO" | "WHITE" | "BLACK";
}

/**
 * Swiss pairing-engine fields. The wizard never showed these (they live in the
 * expert form, tournament-form.tsx §"Pairing Controls"), but they ARE the Swiss
 * half of `stageConfigSchema`, so a builder card needs them — the labels and the
 * option sets are reused from the expert form so the two surfaces cannot drift.
 */
export function SwissConfigFields({
  values,
  onChange,
}: {
  values: SwissFieldValues;
  onChange: (patch: SwissFieldValues) => void;
}) {
  const t = useTranslations("tournament");

  const engine = values.pairingEngine ?? "BBP_PAIRINGS";

  return (
    <div className="bg-grid-3" style={{ marginBottom: 14 }}>
      <div className="bg-field">
        <label className="bg-label">{t("pairingEngine")}</label>
        <Select
          value={engine}
          onValueChange={(v) => onChange({ pairingEngine: v as SwissFieldValues["pairingEngine"] })}
          items={{ BBP_PAIRINGS: "bbpPairings", JAVAFO: "JaVaFo (FIDE)" }}
        >
          <SelectTrigger aria-label={t("pairingEngine")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="BBP_PAIRINGS">bbpPairings</SelectItem>
            <SelectItem value="JAVAFO">JaVaFo (FIDE)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {engine === "BBP_PAIRINGS" && (
        <div className="bg-field">
          <label className="bg-label">{t("pairingAlgorithm")}</label>
          <Select
            value={values.pairingAlgorithm ?? "DUTCH"}
            onValueChange={(v) => onChange({ pairingAlgorithm: v as SwissFieldValues["pairingAlgorithm"] })}
            items={{ DUTCH: t("dutchSystem"), BURSTEIN: t("bursteinSystem") }}
          >
            <SelectTrigger aria-label={t("pairingAlgorithm")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="DUTCH">{t("dutchSystem")}</SelectItem>
              <SelectItem value="BURSTEIN">{t("bursteinSystem")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="bg-field">
        <label className="bg-label">{t("acceleration")}</label>
        <Select
          value={values.accelerationType ?? "NONE"}
          onValueChange={(v) => onChange({ accelerationType: v as SwissFieldValues["accelerationType"] })}
          items={{ NONE: t("accelerationNone"), BAKU: t("bakuAcceleration"), STANDARD: t("standardAcceleration") }}
        >
          <SelectTrigger aria-label={t("acceleration")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="NONE">{t("accelerationNone")}</SelectItem>
            <SelectItem value="BAKU">{t("bakuAcceleration")}</SelectItem>
            <SelectItem value="STANDARD">{t("standardAcceleration")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="bg-field">
        <label className="bg-label">{t("initialColor")}</label>
        <Select
          value={values.initialColor ?? "AUTO"}
          onValueChange={(v) => onChange({ initialColor: v as SwissFieldValues["initialColor"] })}
          items={{ AUTO: t("autoColor"), WHITE: t("whiteForTop"), BLACK: t("blackForTop") }}
        >
          <SelectTrigger aria-label={t("initialColor")}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="AUTO">{t("autoColor")}</SelectItem>
            <SelectItem value="WHITE">{t("whiteForTop")}</SelectItem>
            <SelectItem value="BLACK">{t("blackForTop")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

// ─── Placement bracket ────────────────────────────────────────────────────

/**
 * `nonPow2` is REQUIRED by `placementBracketStageConfigSchema` — an authored
 * placement stage must make an explicit choice, so this select has no empty
 * state.
 */
export function PlacementConfigFields({
  value,
  onChange,
  idPrefix = "",
}: {
  value: "BYES" | "REJECT";
  onChange: (next: "BYES" | "REJECT") => void;
  idPrefix?: string;
}) {
  const t = useTranslations("stages");

  return (
    <div className="bg-grid-2" style={{ marginBottom: 14 }}>
      <div className="bg-field">
        <label className="bg-label" id={`${idPrefix}nonPow2-label`}>
          {t("builder.nonPow2")}
        </label>
        <Select
          value={value}
          onValueChange={(v) => onChange(v as "BYES" | "REJECT")}
          items={{ BYES: t("builder.nonPow2Byes"), REJECT: t("builder.nonPow2Reject") }}
        >
          <SelectTrigger aria-labelledby={`${idPrefix}nonPow2-label`}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="BYES">{t("builder.nonPow2Byes")}</SelectItem>
            <SelectItem value="REJECT">{t("builder.nonPow2Reject")}</SelectItem>
          </SelectContent>
        </Select>
        {help(t("builder.nonPow2Help"))}
      </div>
    </div>
  );
}

// ─── Stage-card dispatcher ────────────────────────────────────────────────

/**
 * The builder card's collapsible body: renders whichever field block the
 * stage's `pairingSystem` owns, editing the `Stage.config` JSON in place.
 * `WAM` renders nothing — a WAM stage has no authored options (the group
 * draw and the WAM generator own its shape); it is stage 0 of a WAM
 * tournament, alone or followed by a knockout / placement stage
 * (`validatePipeline`'s `wamNotAllowed`).
 */
export function StageConfigFields({
  config,
  onConfigChange,
  idPrefix = "",
}: {
  config: StageConfig;
  onConfigChange: (next: StageConfig) => void;
  idPrefix?: string;
}) {
  switch (config.pairingSystem) {
    case "SWISS":
    case "SWISS_TEAM":
      return (
        <SwissConfigFields
          values={config}
          onChange={(patch) => onConfigChange({ ...config, ...patch })}
        />
      );
    case "ROUND_ROBIN":
    case "RR_TEAM":
      return (
        <RoundRobinConfigFields
          values={config}
          onChange={(patch) => onConfigChange(patchRoundRobinConfig(config, patch))}
          show={{ groupCount: true, doubleRound: true }}
          idPrefix={idPrefix}
        />
      );
    case "KNOCKOUT":
      return (
        <KnockoutConfigFields
          values={config}
          teamVariant={false}
          onChange={(patch) => onConfigChange(patchKnockoutConfig(config, patch))}
          idPrefix={idPrefix}
        />
      );
    case "KNOCKOUT_TEAM":
      return (
        <KnockoutConfigFields
          values={config}
          teamVariant
          onChange={(patch) =>
            onConfigChange({
              ...config,
              // A team bracket is structurally single-elimination; the schema
              // uses a literal, so never write anything else.
              thirdPlaceMatch: patch.thirdPlaceMatch ?? config.thirdPlaceMatch,
            })
          }
          idPrefix={idPrefix}
        />
      );
    case "PLACEMENT_BRACKET":
      return (
        <PlacementConfigFields
          value={config.nonPow2}
          onChange={(nonPow2) => onConfigChange({ ...config, nonPow2 })}
          idPrefix={idPrefix}
        />
      );
    case "WAM":
      return null;
  }
}
