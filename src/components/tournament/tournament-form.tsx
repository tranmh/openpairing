"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { SectionHelp } from "@/components/ui/section-help";
import {
  tournamentFormSchema,
  type TournamentFormValues,
  tournamentDefaults,
} from "@/lib/validations/tournament";
import { TiebreakConfig } from "@/components/tournament/tiebreak-config";
import { CategoryConfig } from "@/components/tournament/category-config";
import type { CategoryKind } from "@/lib/category/predicate";
import { ScheduleTab } from "@/components/tournament/schedule-tab";
import { PrizeConfig } from "./prize-config";
import { CollaboratorsConfig } from "./collaborators-config";
import { DescriptionTab } from "./description-tab";
import { DangerZone } from "./danger-zone";
import { FideModeBreakGlassDialog } from "./fide-mode-break-glass-dialog";
import { BlockedActionDialog } from "@/components/blocks/blocked-action-dialog";
import {
  isTeamTournament,
  isKnockoutTournament,
  isRoundRobinSystem,
  isSystem,
} from "@/lib/tournament-types";
import { keepStoredValueErrors, tabOfFirstError, type TournamentFormSectionProps } from "./form/form-context";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { GeneralTab } from "./form/general-tab";
import { OtherTab } from "./form/other-tab";
import type { FideModeStage } from "@/lib/tournament-settings/fide-mode-rules";
import { SelfServiceTab } from "./form/self-service-tab";
import { useTournamentSubmit } from "./form/use-tournament-submit";
import { isKoBracketShapeLocked, isTestCopyVisibilityLocked } from "@/lib/tournament-settings/settings-locks";

interface TiebreakConfigItem {
  type: string;
  priority: number;
  parameters?: Record<string, unknown>;
}

interface CategoryConfigItem {
  id?: string;
  prizeAmounts?: number[];
  type: CategoryKind;
  name: string;
  maxValue: number;
  priority: number;
}

interface TournamentFormProps {
  initialData?: TournamentFormValues & { id?: string };
  mode: "create" | "edit";
  tiebreakConfigs?: TiebreakConfigItem[];
  categoryConfigs?: CategoryConfigItem[];
  isOwner?: boolean;
  registrationToken?: string | null;
  // Chess960 variant + mode are locked once any round exists (server-enforced)
  chess960Locked?: boolean;
  /** A game runs or is paused (`isOnlineSettingsLocked`): online play and its time control are greyed out. */
  onlineLocked?: boolean;
  /** Persisted FIDE-mode status (edit mode). Drives the toggle/badge; the
   *  transitions themselves are server-enforced. */
  fideModeStatus?: "NONE" | "ACTIVE" | "REVOKED";
  /** ISO timestamp of the break-glass revoke, for the REVOKED badge. */
  fideModeRevokedAt?: string | null;
  /** True once any round exists — FIDE mode can then no longer be enabled. */
  hasGeneratedRounds?: boolean;
  /** The schedule's pairings have several games (`Tournament.encounterInSchedule`). */
  encounterInSchedule?: boolean;
  /** Players (teams) entered: how many rounds the cycles of a round robin make. */
  entrantCount?: number | null;
  /** The tournament's stages, pipeline order: the FIDE-mode checkbox names a non-Swiss one (final review, finding 4(a)). */
  stages?: readonly FideModeStage[];
  /** The system of an appended knockout stage of a type that is no knockout
   *  type (review finding 5): the knockout settings show for it. */
  knockoutStageSystem?: string | null;
  /** A round of that bracket exists: its shape is locked (KO_BRACKET_LOCKED). */
  hasBracketRounds?: boolean;
  /** A test copy (docs/plans/arbiter-flexibility.md, Phase 6): its visibility
   *  stays DRAFT (the settings PUT answers TEST_COPY_NOT_PUBLIC otherwise). */
  isTestCopy?: boolean;
  /** Foreign ARBITER studying someone else's configuration: render all
   *  current values but disable every field and hide every mutating
   *  affordance (defense in depth — the mutating APIs 403 anyway). */
  readOnly?: boolean;
  /** The tab shown first (the edit page's `?tab=`; the reset workaround opens "other"). */
  initialTab?: string;
}

const TAB_KEYS = [
  "general",
  "description",
  "other",
  "tiebreaks",
  "categories",
  "schedule",
  "prizes",
  "self-service",
  "collaborators",
] as const;

type TabKey = (typeof TAB_KEYS)[number];

function isTabKey(value: string | undefined): value is TabKey {
  return value !== undefined && (TAB_KEYS as readonly string[]).includes(value);
}

export function TournamentForm({ initialData, mode, tiebreakConfigs, categoryConfigs, isOwner = true, registrationToken, chess960Locked = false, onlineLocked = false, fideModeStatus = "NONE", fideModeRevokedAt = null, hasGeneratedRounds = false, encounterInSchedule = false, entrantCount = null, stages, knockoutStageSystem = null, hasBracketRounds = false, isTestCopy = false, initialTab, readOnly = false }: TournamentFormProps) {
  const router = useRouter();
  const [tab, setTab] = useState<TabKey>(isTabKey(initialTab) ? initialTab : "general");
  const { loading, breakGlassData, setBreakGlassData, block, dismissBlock, onSubmit } = useTournamentSubmit({
    mode,
    initialData,
    readOnly,
    router,
  });
  const t = useTranslations("tournament");
  const th = useTranslations("arbiterHelp");
  const tc = useTranslations("common");
  const tTabs = useTranslations("tabs");

  const {
    register,
    handleSubmit,
    formState: { errors },
    setValue,
    control,
  } = useForm<TournamentFormValues>({
    resolver: (async (values: TournamentFormValues, context: unknown, options: never) => {
      const result = await (zodResolver(tournamentFormSchema) as never as (
        v: TournamentFormValues,
        c: unknown,
        o: never,
      ) => Promise<{ values: object; errors: Record<string, unknown> }>)(values, context, options);
      if (mode !== "edit" || Object.keys(result.errors).length === 0) return result;
      // A stored value the arbiter left alone keeps saving (form-context.ts).
      const errors = keepStoredValueErrors(result.errors, values, initialData);
      return Object.keys(errors).length === 0 ? { values, errors: {} } : { values: {}, errors };
    }) as never,
    defaultValues: initialData || tournamentDefaults,
  });

  // useWatch instead of watch(): watch() is incompatible with the React
  // Compiler (react-hooks/incompatible-library) and forces the whole
  // component to skip memoization. defaultValues are complete, so the
  // DeepPartial return type can be narrowed back to the full shape.
  const values = useWatch({ control }) as TournamentFormValues;

  const tournamentType = values.type;
  const isTeam = isTeamTournament(tournamentType);
  const isWam = isSystem(tournamentType, "WAM");
  const isKnockout = isKnockoutTournament(tournamentType);
  // Round-robin (individual or team) in an automatic mode.
  const rrAuto = isRoundRobinSystem(tournamentType) && values.rrMode !== "manual";

  // Every tab / section component receives this bundle as props (see
  // form/form-context.ts): the watched values and derived flags are computed
  // once here, exactly as while the tabs were inline.
  const sectionProps: TournamentFormSectionProps = {
    register,
    setValue,
    errors,
    values,
    mode,
    readOnly,
    tournamentType,
    isTeam,
    isWam,
    isKnockout,
    rrAuto,
  };

  const tabs: { key: TabKey; label: string; show?: boolean }[] = [
    { key: "general", label: tTabs("general") },
    { key: "description", label: tTabs("description") },
    { key: "other", label: tTabs("other") },
    { key: "tiebreaks", label: tTabs("tiebreaks") },
    { key: "categories", label: tTabs("categories") },
    { key: "schedule", label: tTabs("schedule") },
    { key: "prizes", label: tTabs("prizes") },
    { key: "self-service", label: tTabs("selfService") },
    {
      key: "collaborators",
      label: tTabs("collaborators"),
      show: mode === "edit" && isOwner && !readOnly,
    },
  ];

  return (
    <>
    {/* A refused submit shows the tab of the first error (the error itself
        is under its field); before, the form stayed on the tab on show. */}
    <form onSubmit={handleSubmit(onSubmit, (fieldErrors) => setTab(tabOfFirstError(fieldErrors)))}>
      <SectionHelp text={th("settings.section")} />
      {/* Sub-tabs styled as Board Grid tabs */}
      <div
        className="bg-tabs"
        role="tablist"
        aria-label={t("tournamentDetails")}
        style={{ padding: 0, marginBottom: 18, background: "transparent" }}
      >
        {tabs
          .filter((tt) => tt.show !== false)
          .map((tt) => (
            <button
              key={tt.key}
              type="button"
              role="tab"
              aria-selected={tab === tt.key}
              className={`t${tab === tt.key ? " on" : ""}`}
              onClick={() => setTab(tt.key)}
            >
              {tt.label}
            </button>
          ))}
      </div>

      {/* View-only mode (foreign arbiter): native form controls — inputs,
          selects, checkboxes, buttons (incl. dnd-kit drag handles and the
          per-tab save buttons of nested config panels) — are disabled by the
          fieldset; the tab strip above stays interactive for browsing. */}
      <fieldset
        disabled={readOnly}
        style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
      >

      {tab === "general" && (
        <GeneralTab
          {...sectionProps}
          // The settings PUT's KO_BRACKET_LOCKED predicate: a knockout type
          // any round, an appended knockout stage a round of its bracket.
          koBracketLocked={isKoBracketShapeLocked(hasGeneratedRounds, isKnockout || isGroupKnockout(values) ? hasGeneratedRounds : hasBracketRounds)}
          entrantCount={entrantCount}
          roundsPaired={hasGeneratedRounds}
          knockoutStageSystem={isKnockout ? null : knockoutStageSystem}
          // The settings PUT's TEST_COPY_NOT_PUBLIC predicate.
          visibilityLocked={isTestCopyVisibilityLocked(isTestCopy)}
        />
      )}

      {tab === "description" && (
        <div className="bg-form-card">
          <h2>{tTabs("description")}</h2>
          <DescriptionTab
            tournamentId={initialData?.id}
            valueDe={values.descriptionDe ?? ""}
            valueEn={values.descriptionEn ?? ""}
            onChangeDe={(html) => setValue("descriptionDe", html, { shouldDirty: true })}
            onChangeEn={(html) => setValue("descriptionEn", html, { shouldDirty: true })}
            readOnly={readOnly}
          />
        </div>
      )}

      {tab === "other" && (
        <OtherTab
          {...sectionProps}
          chess960Locked={chess960Locked}
          fideModeStatus={fideModeStatus}
          fideModeRevokedAt={fideModeRevokedAt}
          hasGeneratedRounds={hasGeneratedRounds}
          encounterInSchedule={encounterInSchedule}
          stages={stages}
        />
      )}

      {tab === "tiebreaks" && (
        <div className="bg-form-card">
          {initialData?.id ? (
            <TiebreakConfig
              tournamentId={initialData.id}
              initialConfig={tiebreakConfigs ?? []}
              tournamentType={values.type}
            />
          ) : (
            <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
              {t("saveFirstTiebreaks")}
            </p>
          )}
        </div>
      )}

      {tab === "categories" && (
        <div className="bg-form-card">
          {initialData?.id ? (
            <CategoryConfig
              tournamentId={initialData.id}
              tournamentYear={
                initialData.dateFrom
                  ? new Date(initialData.dateFrom).getFullYear()
                  : new Date().getFullYear()
              }
              initialConfig={categoryConfigs ?? []}
              schoolTournament={values.isSchoolTournament ?? false}
            />
          ) : (
            <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
              {t("saveFirstCategories")}
            </p>
          )}
        </div>
      )}

      {tab === "schedule" && (
        <div className="bg-form-card">
          {initialData?.id ? (
            <ScheduleTab
              tournamentId={initialData.id}
              totalRounds={values.rounds}
            />
          ) : (
            <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
              {t("saveFirstSchedule")}
            </p>
          )}
        </div>
      )}

      {tab === "prizes" && (
        <div className="bg-form-card">
          {initialData?.id ? (
            <PrizeConfig
              tournamentId={initialData.id}
              prizeCurrency={values.prizeCurrency ?? "EUR"}
              prizeSplitMethod={values.prizeSplitMethod ?? "HORT"}
              onCurrencyChange={(v) => setValue("prizeCurrency", v)}
              onSplitMethodChange={(v) => setValue("prizeSplitMethod", v as "HORT" | "NO_SPLIT" | "EQUAL_SPLIT")}
              prizeDoublePrizes={values.prizeDoublePrizes ?? "NONE"}
              prizeRounding={values.prizeRounding ?? "CENT"}
              onDoublePrizesChange={(v) => setValue("prizeDoublePrizes", v as "NONE" | "ALLOWED")}
              onRoundingChange={(v) => setValue("prizeRounding", v as "CENT" | "WHOLE")}
              isTeam={isTeam}
            />
          ) : (
            <p style={{ color: "var(--bg-muted)", fontSize: "0.8125rem" }}>
              {t("saveFirstPrizes")}
            </p>
          )}
        </div>
      )}

      {tab === "self-service" && (
        <SelfServiceTab
          {...sectionProps}
          initialData={initialData}
          registrationToken={registrationToken}
          onlineLocked={onlineLocked}
        />
      )}

      {/* Collaborators panel exposes collaborator emails and its GET is 403
          for read-only — never render it (and never fetch) in that mode. */}
      {tab === "collaborators" && mode === "edit" && isOwner && !readOnly && initialData?.id && (
        <div className="bg-form-card">
          <CollaboratorsConfig tournamentId={initialData.id} />
        </div>
      )}
      </fieldset>

      <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
        {!readOnly && (
          <button type="submit" className="bg-btn acc" disabled={loading}>
            {loading ? tc("saving") : mode === "create" ? t("createTournament") : t("saveChanges")}
          </button>
        )}
        <button type="button" className="bg-btn ghost" onClick={() => router.back()}>
          {tc("cancel")}
        </button>
      </div>
    </form>
    <FideModeBreakGlassDialog
      open={breakGlassData !== null}
      onOpenChange={(open) => {
        if (!open) setBreakGlassData(null);
      }}
      onConfirm={() => {
        const data = breakGlassData;
        setBreakGlassData(null);
        if (data) void onSubmit(data, true);
      }}
    />
    {/* A lock of the settings PUT (knockout bracket shape, Chess960, rounds
        below a round that exists, a test copy's visibility): what and why,
        with the ways out as links (reset, copy, the pairings). */}
    <BlockedActionDialog
      block={block}
      working={loading}
      onAccept={dismissBlock}
      onCancel={dismissBlock}
      onWorkaround={dismissBlock}
      actionIds={[]}
    />
    {mode === "edit" && isOwner && !readOnly && tab === "other" && initialData?.id && (
      <DangerZone tournamentId={initialData.id} tournamentName={initialData.name} />
    )}
    </>
  );
}
