"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { toast } from "sonner";
import { Search, Loader2 } from "lucide-react";
import {
  registrationFormSchema,
  registrationDefaults,
  type RegistrationFormValues,
} from "@/lib/validations/registration";
import { requireSchoolGrade } from "@/lib/registration/school-grade";
import type { DwzSearchPlayer } from "@/lib/rating-lists/dwz-search";
import { apiFetch } from "@/lib/client/api-fetch";

export interface TournamentConsentInfo {
  /** Tournament's current privacy notice version. Required to be accepted by the player. */
  privacyVersion: string;
  /** When non-null, the tournament has rules that must also be accepted. */
  rulesVersion: string | null;
  rulesText: string | null;
  rulesUrl: string | null;
}

interface RegistrationFormProps {
  slugOrId: string;
  onRegistered?: () => void;
  inviteToken?: string;
  /** Tournament consent metadata; when omitted the form falls back to a default privacyVersion="1.0". */
  tournament?: TournamentConsentInfo;
  /** School tournament: the club field is "Club / School" and the grade is required (F-B1). */
  schoolTournament?: boolean;
}

/** The form's schema in a school tournament: the grade is required. */
const schoolRegistrationFormSchema = registrationFormSchema.superRefine(requireSchoolGrade);

const titles = ["", "GM", "IM", "FM", "CM", "WGM", "WIM", "WFM", "WCM"];

export function RegistrationForm({
  slugOrId,
  onRegistered,
  inviteToken,
  tournament,
  schoolTournament = false,
}: RegistrationFormProps) {
  const t = useTranslations("publicRegistration");
  const tc = useTranslations("common");
  const tp = useTranslations("player");
  const ta = useTranslations("auth");
  const treg = useTranslations("registration.consents");

  const privacyVersion = tournament?.privacyVersion ?? "1.0";
  const rulesVersion = tournament?.rulesVersion ?? null;
  const requiresRulesAcceptance = !!rulesVersion;

  const [loading, setLoading] = useState(false);
  const [acceptedRules, setAcceptedRules] = useState(false);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [profileConsent, setProfileConsent] = useState(false);
  const [rulesPreview, setRulesPreview] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<RegistrationFormValues>({
    resolver: zodResolver(schoolTournament ? schoolRegistrationFormSchema : registrationFormSchema) as never,
    defaultValues: registrationDefaults,
  });

  async function onSubmit(data: RegistrationFormValues) {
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
      const registerUrl = inviteToken
        ? `/api/public/tournaments/${slugOrId}/register?invite=${encodeURIComponent(inviteToken)}`
        : `/api/public/tournaments/${slugOrId}/register`;
      const res = await apiFetch(
        registerUrl,
        {
          method: "POST",
          body: {
            ...data,
            acceptedRulesVersion: requiresRulesAcceptance ? rulesVersion : undefined,
            acceptedPrivacyVersion: privacyVersion,
            photoConsent,
            profileConsent,
          },
          parse: "none",
          errorBody: "strict",
        }
      );

      if (!res.ok) {
        toast.error(res.error || t("failed"));
        return;
      }

      toast.success(t("submitted"));
      reset();
      setAcceptedRules(false);
      setAcceptedPrivacy(false);
      setPhotoConsent(false);
      setProfileConsent(false);
      onRegistered?.();
    } catch {
      toast.error(t("failed"));
    } finally {
      setLoading(false);
    }
  }

  const applySearchData = useCallback(
    (data: Partial<RegistrationFormValues>) => {
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined) {
          setValue(key as keyof RegistrationFormValues, value as never, {
            shouldValidate: true,
          });
        }
      }
    },
    [setValue],
  );

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="bg-form-card"
      style={{ padding: 24, display: "flex", flexDirection: "column", gap: 22 }}
    >
      {/* DSB Profile Lookup */}
      <DsbProfileSearch onSelect={applySearchData} slugOrId={slugOrId} />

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
          {t("playerDetails")}
        </legend>

        <div className="bg-field">
          <label className="bg-label" htmlFor="name">
            {t("nameRequired")}
          </label>
          <input
            id="name"
            className="bg-input"
            {...register("name")}
            placeholder={t("fullName")}
          />
          {errors.name && (
            <small style={{ color: "var(--bg-err)" }}>{errors.name.message}</small>
          )}
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="title">
              {tc("title")}
            </label>
            <select
              id="title"
              className="bg-select"
              defaultValue=""
              onChange={(e) => setValue("title", e.target.value || undefined)}
            >
              <option value="">{t("noTitle")}</option>
              {titles
                .filter((title) => title)
                .map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
            </select>
          </div>

          <div className="bg-field">
            <label className="bg-label" htmlFor="federation">
              {tc("federation")}
            </label>
            <input
              id="federation"
              className="bg-input"
              {...register("federation")}
              placeholder={t("fedPlaceholder")}
            />
          </div>
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="ratingNational">
              {t("nationalRating")}
            </label>
            <input
              id="ratingNational"
              className="bg-input"
              type="number"
              {...register("ratingNational", { valueAsNumber: true })}
            />
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="ratingInternational">
              {t("fideRating")}
            </label>
            <input
              id="ratingInternational"
              className="bg-input"
              type="number"
              {...register("ratingInternational", { valueAsNumber: true })}
            />
          </div>
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="fideId">
              {t("fideId")}
            </label>
            <input
              id="fideId"
              className="bg-input"
              {...register("fideId")}
            />
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="nationalId">
              {t("nationalId")}
            </label>
            <input
              id="nationalId"
              className="bg-input"
              {...register("nationalId")}
            />
          </div>
        </div>

        <div className="bg-grid-2">
          <div className="bg-field">
            <label className="bg-label" htmlFor="birthDate">
              {t("dateOfBirth")}
            </label>
            <input
              id="birthDate"
              className="bg-input"
              type="date"
              {...register("birthDate")}
            />
          </div>
          <div className="bg-field">
            <label className="bg-label" htmlFor="sex">
              {tp("sex")}
            </label>
            <select
              id="sex"
              className="bg-select"
              defaultValue=""
              onChange={(e) => setValue("sex", e.target.value || undefined)}
            >
              <option value="">{t("notSpecified")}</option>
              <option value="M">{t("male")}</option>
              <option value="F">{t("female")}</option>
            </select>
          </div>
        </div>

        <div className="bg-field">
          <label className="bg-label" htmlFor="club">
            {schoolTournament ? tp("clubOrSchool") : tc("club")}
          </label>
          <input
            id="club"
            className="bg-input"
            {...register("club")}
            placeholder={t("clubName")}
          />
        </div>

        {schoolTournament && (
          <div className="bg-field">
            <label className="bg-label" htmlFor="klassenstufe">
              {tp("klassenstufe")}
            </label>
            <input
              id="klassenstufe"
              className="bg-input"
              style={{ maxWidth: 160 }}
              aria-describedby="klassenstufe-help"
              aria-invalid={errors.klassenstufe ? true : undefined}
              {...register("klassenstufe")}
            />
            <small id="klassenstufe-help" style={{ color: "var(--bg-muted)", fontSize: 11 }}>
              {t("gradeHelp")}
            </small>
            {errors.klassenstufe && (
              <small style={{ color: "var(--bg-err)" }}>{t("gradeRequired")}</small>
            )}
          </div>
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
                fontSize: 13,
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
                <span style={{ fontSize: 11, color: "var(--bg-muted)" }}>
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
                  fontSize: 12,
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
            fontSize: 13,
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
            <span style={{ fontSize: 11, color: "var(--bg-muted)" }}>
              (v{privacyVersion})
            </span>
          </span>
        </label>

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: 13,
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

        <label
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 8,
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          <input
            type="checkbox"
            checked={profileConsent}
            onChange={(e) => setProfileConsent(e.target.checked)}
            aria-label={treg("profileConsentLabel")}
            style={{ marginTop: 3 }}
          />
          <span>{treg("profileConsent")}</span>
        </label>
      </fieldset>

      <button
        type="submit"
        className="bg-btn acc lg"
        disabled={loading || (requiresRulesAcceptance && !acceptedRules) || !acceptedPrivacy}
        style={{ width: "100%" }}
      >
        {loading ? t("submitting") : ta("register")}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// DSB Profile Search (inline in registration form)
// ---------------------------------------------------------------------------

interface DsbProfileSearchProps {
  slugOrId: string;
  onSelect: (data: Partial<RegistrationFormValues>) => void;
}

const DSB_PAGE_SIZE = 50;

function DsbProfileSearch({ onSelect }: DsbProfileSearchProps) {
  const t = useTranslations("publicRegistration");
  const tc = useTranslations("common");

  const [query, setQuery] = useState("");
  const [clubQuery, setClubQuery] = useState("");
  const [results, setResults] = useState<DwzSearchPlayer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [expanded, setExpanded] = useState(false);

  async function runSearch(targetPage: number) {
    const trimmedName = query.trim();
    const trimmedClub = clubQuery.trim();
    if (trimmedName.length < 2 && trimmedClub.length < 2) return;

    setLoading(true);
    setSearched(true);
    setUnavailable(false);

    try {
      const params = new URLSearchParams();
      if (trimmedName.length >= 2) params.set("q", trimmedName);
      if (trimmedClub.length >= 2) params.set("club", trimmedClub);
      params.set("limit", String(DSB_PAGE_SIZE));
      params.set("offset", String((targetPage - 1) * DSB_PAGE_SIZE));

      const res = await apiFetch<{ available?: boolean; players?: DwzSearchPlayer[]; total?: number }>(
        `/api/public/dwz/search?${params.toString()}`,
        { errorBody: "skip" },
      );
      if (!res.ok) {
        setResults([]);
        setTotal(0);
        return;
      }
      const data = res.data;
      if (!data.available) {
        setUnavailable(true);
        setResults([]);
        setTotal(0);
        return;
      }
      setResults(data.players ?? []);
      setTotal(data.total ?? 0);
      setPage(targetPage);
    } catch {
      setResults([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }

  function handleSearch() {
    void runSearch(1);
  }

  function handleSelect(player: DwzSearchPlayer) {
    // Name format is "Lastname,Firstname" — format as "Lastname, Firstname"
    const commaIdx = player.name.indexOf(",");
    const displayName = commaIdx >= 0
      ? `${player.name.slice(0, commaIdx).trim()}, ${player.name.slice(commaIdx + 1).trim()}`
      : player.name;

    onSelect({
      name: displayName,
      ratingNational: Math.max(player.dwz || 0, 0),
      ratingInternational: 0,
      fideId: player.fideId || undefined,
      nationalId: player.nationalId || undefined,
      birthDate: player.birthDate ? `${player.birthDate}-01-01` : undefined,
      federation: player.federation || undefined,
      sex: player.sex || undefined,
      club: player.club || undefined,
      // Carry the DWZ index through approval so the resulting Player gets the
      // correct rating-preview development-coefficient cap ("+276" fix).
      dwzIndex: player.dwzIndex ?? undefined,
    });
    setExpanded(false);
    toast.success(t("profileLoaded", { name: displayName }));
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearch();
    }
  }

  if (unavailable) return null;

  return (
    <div
      style={{
        border: "1px dashed var(--bg-rule2)",
        background: "var(--bg-bg2)",
        padding: 14,
      }}
    >
      <button
        type="button"
        style={{
          display: "flex",
          width: "100%",
          alignItems: "center",
          gap: 8,
          textAlign: "left",
          fontSize: 13,
          fontWeight: 500,
          background: "transparent",
          border: 0,
          padding: 0,
          cursor: "pointer",
          color: "var(--bg-ink)",
          font: "inherit",
        }}
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
      >
        <Search
          className="h-4 w-4"
          aria-hidden="true"
          style={{ color: "var(--bg-muted)" }}
        />
        {t("findDsb")}
        <span
          style={{
            marginLeft: "auto",
            fontSize: 11,
            color: "var(--bg-muted)",
          }}
        >
          {expanded ? t("hide") : t("autoFillDsb")}
        </span>
      </button>

      {expanded && (
        <div
          style={{
            marginTop: 12,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
            className="dsb-search-row"
          >
            <input
              className="bg-input"
              placeholder={t("dsbSearchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <input
              className="bg-input"
              placeholder={t("dsbClubPlaceholder")}
              value={clubQuery}
              onChange={(e) => setClubQuery(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              type="button"
              className="bg-btn ghost"
              onClick={handleSearch}
              disabled={
                loading ||
                (query.trim().length < 2 && clubQuery.trim().length < 2)
              }
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {loading && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "16px 0",
              }}
            >
              <Loader2
                className="h-4 w-4 animate-spin"
                aria-hidden="true"
                style={{ color: "var(--bg-muted)" }}
              />
            </div>
          )}

          {!loading && searched && results.length === 0 && (
            <p style={{ fontSize: 13, color: "var(--bg-muted)" }}>
              {t("noPlayersFound")}
            </p>
          )}

          {!loading && results.length > 0 && (
            <>
              <div
                style={{
                  maxHeight: 500,
                  overflow: "auto",
                  border: "1px solid var(--bg-rule)",
                }}
              >
                <table className="bg-table">
                  <thead>
                    <tr>
                      <th>{tc("name")}</th>
                      <th>DWZ</th>
                      <th>{tc("club")}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((player) => (
                      <tr key={player.id}>
                        <td>{player.name}</td>
                        <td className="num">{player.dwz || "-"}</td>
                        <td>{player.club || "-"}</td>
                        <td className="right">
                          <button
                            type="button"
                            className="bg-btn ghost sm"
                            onClick={() => handleSelect(player)}
                          >
                            {t("use")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationControls
                page={page}
                pageSize={DSB_PAGE_SIZE}
                total={total}
                onPageChange={(p) => void runSearch(p)}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
