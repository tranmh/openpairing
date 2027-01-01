"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { z } from "zod";
import {
  teamRegistrationPlayerSchema,
} from "@/lib/validations/team-registration";
import type { TournamentConsentInfo } from "@/components/public/registration-form";
import { FeePreview } from "@/components/fees/fee-text";
import type { FeeSettings } from "@/lib/fees/tiers";
import { apiFetch } from "@/lib/client/api-fetch";
import { FIELD_OF, missingFields, type RegistrationField } from "@/lib/registration/requirements";
import { requireSchoolGrade } from "@/lib/registration/school-grade";

/**
 * Client-side form schema: the roster + team identity the captain fills in.
 * Consents are collected as separate checkbox state (same pattern as the
 * individual RegistrationForm) and merged into the POST body.
 */
const teamFormClientSchema = z.object({
  teamName: z.string().min(1, "Team name is required").max(200),
  teamShortName: z.string().max(50).optional(),
  captainName: z.string().max(200).optional(),
  players: z.array(teamRegistrationPlayerSchema).min(1).max(20),
});

/** A school tournament's roster: every player's grade is required (F-B1); so is what the tournament demands. */
const teamFormSchema = (school: boolean, required: readonly RegistrationField[]) =>
  teamFormClientSchema.extend({
    players: z
      .array(
        teamRegistrationPlayerSchema.superRefine((player, ctx) => {
          if (school) requireSchoolGrade(player, ctx);
          for (const field of missingFields(player, required)) ctx.addIssue({ code: "custom", path: [FIELD_OF[field]], message: "missing" });
        }),
      )
      .min(1)
      .max(20),
  });

type TeamFormClientValues = z.infer<typeof teamFormClientSchema>;

const emptyPlayer = { name: "", ratingNational: 0, ratingInternational: 0 };

interface TeamRegistrationFormProps {
  slugOrId: string;
  onRegistered?: () => void;
  inviteToken?: string;
  tournament?: TournamentConsentInfo;
  /** School tournament: the club field is "Club / School" and every player's grade is required (F-B1). */
  schoolTournament?: boolean;
  /** What the tournament demands of every player (checked again on the server). */
  required?: readonly RegistrationField[];
  fees?: FeeSettings;
  currency?: string;
}

export function TeamRegistrationForm({
  slugOrId,
  onRegistered,
  inviteToken,
  tournament,
  schoolTournament = false,
  required = [],
  fees,
  currency = "EUR",
}: TeamRegistrationFormProps) {
  const t = useTranslations("publicRegistration");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const treg = useTranslations("registration.consents");

  const privacyVersion = tournament?.privacyVersion ?? "1.0";
  const rulesVersion = tournament?.rulesVersion ?? null;
  const requiresRulesAcceptance = !!rulesVersion;

  const [loading, setLoading] = useState(false);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [rulesPreview, setRulesPreview] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<TeamFormClientValues>({
    resolver: zodResolver(teamFormSchema(schoolTournament, required)) as never,
    defaultValues: {
      teamName: "",
      players: [
        { ...emptyPlayer },
        { ...emptyPlayer },
        { ...emptyPlayer },
        { ...emptyPlayer },
      ],
    },
  });

  const mark = (field: RegistrationField) => (required.includes(field) ? " *" : "");
  const missing = (index: number, field: RegistrationField) =>
    errors.players?.[index]?.[FIELD_OF[field]] && <small style={{ color: "var(--bg-err)" }}>{t("fieldMissing", { field: t(`fields.${field}`) })}</small>;

  const { fields, append, remove } = useFieldArray({ control, name: "players" });
  const roster = useWatch({ control, name: "players" });

  async function onSubmit(data: TeamFormClientValues) {
    if (requiresRulesAcceptance && !acceptedRules) {
      toast.error(treg("mustAcceptRules"));
      return;
    }
    if (!acceptedPrivacy) {
      toast.error(treg("mustAcceptPrivacy"));
      return;
    }
    setLoading(true);
    try {
      const url = inviteToken
        ? `/api/public/tournaments/${slugOrId}/register-team?invite=${encodeURIComponent(inviteToken)}`
        : `/api/public/tournaments/${slugOrId}/register-team`;
      const res = await apiFetch(url, {
        method: "POST",
        body: {
          ...data,
          consents: {
            acceptedRulesVersion: requiresRulesAcceptance ? rulesVersion : undefined,
            acceptedPrivacyVersion: privacyVersion,
            photoConsent,
            profileConsent: false,
          },
        },
        parse: "none",
        errorBody: "strict",
      });

      if (!res.ok) {
        toast.error(res.error || t("teamFailed"));
        return;
      }

      toast.success(t("teamSubmitted"));
      reset();
      setAcceptedRules(false);
      setAcceptedPrivacy(false);
      setPhotoConsent(false);
      onRegistered?.();
    } catch {
      toast.error(t("teamFailed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="bg-form-card"
      style={{ padding: 24, display: "flex", flexDirection: "column", gap: 22 }}
    >
      <fieldset
        style={{
          border: 0,
          padding: 0,
          margin: 0,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <legend className="bg-h3 acc" style={{ marginBottom: 4 }}>
          {t("teamDetails")}
        </legend>

        <div className="bg-field">
          <label className="bg-label" htmlFor="teamName">
            {t("teamNameRequired")}
          </label>
          <input
            id="teamName"
            className="bg-input"
            {...register("teamName")}
            placeholder={t("teamNamePlaceholder")}
          />
          {errors.teamName && (
            <small style={{ color: "var(--bg-err)" }}>{errors.teamName.message}</small>
          )}
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="teamShortName">
              {t("teamShortName")}
            </label>
            <input
              id="teamShortName"
              className="bg-input"
              {...register("teamShortName")}
            />
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="captainName">
              {t("captainName")}
            </label>
            <input
              id="captainName"
              className="bg-input"
              {...register("captainName")}
            />
          </div>
        </div>
      </fieldset>

      <fieldset
        style={{
          border: 0,
          padding: 0,
          margin: 0,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <legend className="bg-h3 acc" style={{ marginBottom: 4 }}>
          {t("teamPlayers")}
        </legend>
        <p style={{ margin: 0, fontSize: "0.75rem", color: "var(--bg-muted)" }}>
          {t("boardOrderHint")}
        </p>

        {fields.map((field, index) => (
          <div
            key={field.id}
            style={{
              border: "1px solid var(--bg-rule)",
              background: "var(--bg-bg2)",
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <span className="bg-label" style={{ marginBottom: 0 }}>
                {t("board", { number: index + 1 })}
              </span>
              {fields.length > 1 && (
                <button
                  type="button"
                  className="bg-btn ghost sm"
                  onClick={() => remove(index)}
                  aria-label={t("removePlayer")}
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="bg-field">
              <label className="bg-label" htmlFor={`players.${index}.name`}>
                {t("nameRequired")}
              </label>
              <input
                id={`players.${index}.name`}
                className="bg-input"
                {...register(`players.${index}.name`)}
                placeholder={t("fullName")}
              />
              {errors.players?.[index]?.name && (
                <small style={{ color: "var(--bg-err)" }}>
                  {errors.players[index]?.name?.message}
                </small>
              )}
            </div>
            <div className="bg-grid-2">
              <div className="bg-field">
                <label
                  className="bg-label"
                  htmlFor={`players.${index}.ratingNational`}
                >
                  {t("nationalRating")}
                </label>
                <input
                  id={`players.${index}.ratingNational`}
                  className="bg-input"
                  type="number"
                  {...register(`players.${index}.ratingNational`, {
                    valueAsNumber: true,
                  })}
                />
              </div>
              <div className="bg-field">
                <label
                  className="bg-label"
                  htmlFor={`players.${index}.ratingInternational`}
                >
                  {t("fideRating")}
                </label>
                <input
                  id={`players.${index}.ratingInternational`}
                  className="bg-input"
                  type="number"
                  {...register(`players.${index}.ratingInternational`, {
                    valueAsNumber: true,
                  })}
                />
              </div>
            </div>
            <div className="bg-grid-2">
              <div className="bg-field">
                <label className="bg-label" htmlFor={`players.${index}.birthDate`}>
                  {t("dateOfBirth")}{mark("BIRTH_YEAR")}
                </label>
                <input
                  id={`players.${index}.birthDate`}
                  className="bg-input"
                  type="date"
                  {...register(`players.${index}.birthDate`)}
                />
                {missing(index, "BIRTH_YEAR")}
              </div>
              <div className="bg-field">
                <label className="bg-label" htmlFor={`players.${index}.club`}>
                  {schoolTournament ? tp("clubOrSchool") : tc("club")}{mark("CLUB")}
                </label>
                <input
                  id={`players.${index}.club`}
                  className="bg-input"
                  {...register(`players.${index}.club`)}
                  placeholder={t("clubName")}
                />
                {missing(index, "CLUB")}
              </div>
            </div>
            {(required.includes("FIDE_ID") || required.includes("FEDERATION")) && (
              <div className="bg-grid-2">
                {(["FIDE_ID", "FEDERATION"] as const)
                  .filter((field) => required.includes(field))
                  .map((field) => (
                    <div className="bg-field" key={field}>
                      <label className="bg-label" htmlFor={`players.${index}.${FIELD_OF[field]}`}>
                        {field === "FIDE_ID" ? t("fideId") : tc("federation")} *
                      </label>
                      <input id={`players.${index}.${FIELD_OF[field]}`} className="bg-input" {...register(`players.${index}.${FIELD_OF[field]}`)} />
                      {missing(index, field)}
                    </div>
                  ))}
              </div>
            )}
            {schoolTournament && (
              <div className="bg-field">
                <label className="bg-label" htmlFor={`players.${index}.klassenstufe`}>
                  {tp("klassenstufe")}
                </label>
                <input
                  id={`players.${index}.klassenstufe`}
                  className="bg-input"
                  style={{ maxWidth: 160 }}
                  aria-describedby={`players.${index}.klassenstufe-help`}
                  aria-invalid={errors.players?.[index]?.klassenstufe ? true : undefined}
                  {...register(`players.${index}.klassenstufe`)}
                />
                <small id={`players.${index}.klassenstufe-help`} style={{ color: "var(--bg-muted)", fontSize: "0.6875rem" }}>
                  {t("gradeHelp")}
                </small>
                {errors.players?.[index]?.klassenstufe && (
                  <small style={{ color: "var(--bg-err)" }}>{t("gradeRequired")}</small>
                )}
              </div>
            )}
          </div>
        ))}

        {fields.length < 20 && (
          <button
            type="button"
            className="bg-btn ghost"
            onClick={() => append({ ...emptyPlayer })}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("addPlayer")}
          </button>
        )}
        {errors.players?.root && (
          <small style={{ color: "var(--bg-err)" }}>
            {errors.players.root.message}
          </small>
        )}
      </fieldset>

      <fieldset
        style={{
          border: "1px solid var(--bg-rule)",
          background: "var(--bg-bg2)",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <legend className="bg-h3" style={{ padding: "0 8px" }}>
          {treg("legalLegend")}
        </legend>

        {requiresRulesAcceptance && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                fontSize: "0.8125rem",
                lineHeight: 1.5,
              }}
            >
              <input
                type="checkbox"
                checked={acceptedRules}
                onChange={(e) => setAcceptedRules(e.target.checked)}
                aria-required="true"
                aria-label={treg("rulesAcceptLabel")}
                style={{ marginTop: 3 }}
              />
              <span>
                {treg("rulesAccept")}{" "}
                {tournament?.rulesUrl ? (
                  <a
                    href={tournament.rulesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      color: "var(--bg-accent)",
                      textDecoration: "underline",
                    }}
                  >
                    {treg("rulesView")}
                  </a>
                ) : tournament?.rulesText ? (
                  <button
                    type="button"
                    onClick={() => setRulesPreview(!rulesPreview)}
                    className="bg-btn link"
                  >
                    {rulesPreview ? treg("rulesHide") : treg("rulesView")}
                  </button>
                ) : null}{" "}
                <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
                  (v{rulesVersion})
                </span>
              </span>
            </label>
            {rulesPreview && tournament?.rulesText && (
              <div
                style={{
                  maxHeight: 192,
                  overflowY: "auto",
                  border: "1px solid var(--bg-rule)",
                  background: "var(--bg-surface)",
                  padding: 12,
                  fontSize: "0.75rem",
                  whiteSpace: "pre-wrap",
                }}
              >
                {tournament.rulesText}
              </div>
            )}
          </div>
        )}

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: "0.8125rem",
            lineHeight: 1.5,
          }}
        >
          <input
            type="checkbox"
            checked={acceptedPrivacy}
            onChange={(e) => setAcceptedPrivacy(e.target.checked)}
            aria-required="true"
            aria-label={treg("privacyAcceptLabel")}
            style={{ marginTop: 3 }}
          />
          <span>
            {treg("privacyAccept")}{" "}
            <Link
              href="/datenschutz"
              target="_blank"
              style={{ color: "var(--bg-accent)", textDecoration: "underline" }}
            >
              {treg("privacyView")}
            </Link>{" "}
            <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
              (v{privacyVersion})
            </span>
          </span>
        </label>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: "0.8125rem",
            lineHeight: 1.5,
          }}
        >
          <input
            type="checkbox"
            checked={photoConsent}
            onChange={(e) => setPhotoConsent(e.target.checked)}
            aria-label={treg("photoConsentLabel")}
            style={{ marginTop: 3 }}
          />
          <span>{treg("photoConsent")}</span>
        </label>
      </fieldset>

      {fees && <FeePreview fees={fees} currency={currency} players={(roster ?? []).filter((p) => p?.name?.trim())} />}
      <button
        type="submit"
        className="bg-btn acc lg"
        disabled={loading || (requiresRulesAcceptance && !acceptedRules) || !acceptedPrivacy}
        style={{ width: "100%" }}
      >
        {loading ? t("submitting") : t("submitTeam")}
      </button>
    </form>
  );
}
