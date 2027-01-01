"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { REGISTRATION_FIELDS } from "@/lib/registration/requirements";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { InviteLinkPanel } from "../invite-link-panel";
import { generateSlugForRegistration } from "../registration-slug";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
import { FeesSection } from "./fees-section";
import { SelfServiceOnlineSection } from "./self-service-online-section";

/** Self-service tab: registration, check-in, result entry, online play, backup. */
export function SelfServiceTab({
  values,
  setValue,
  register,
  errors,
  readOnly,
  mode,
  isTeam,
  initialData,
  registrationToken,
  onlineLocked = false,
}: TournamentFormSectionProps & {
  initialData?: TournamentFormValues & { id?: string };
  registrationToken?: string | null;
  /** A game runs or is paused: online play and its time control are locked. */
  onlineLocked?: boolean;
}) {
  const tSelf = useTranslations("selfService");
  const tPublic = useTranslations("publicRegistration");
  const demanded = values.registrationRequiredFields ?? [];

  return (
    <div className="bg-form-card">
      <h2>{tSelf("title")}</h2>

      <div style={{ marginBottom: 18 }}>
        <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tSelf("registration")}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <input
            id="registrationOpen"
            type="checkbox"
            checked={values.registrationOpen ?? false}
            onChange={(e) => {
              const enabled = e.target.checked;
              setValue("registrationOpen", enabled);
              if (enabled) {
                const { slug, shouldAutoSet } = generateSlugForRegistration(
                  values.publicSlug,
                  values.name || ""
                );
                if (shouldAutoSet) {
                  if (slug) {
                    setValue("publicSlug", slug);
                  }
                  toast.info(tSelf("publicSlugAutoSet"));
                }
              }
            }}
          />
          <label htmlFor="registrationOpen" className="bg-label" style={{ marginBottom: 0 }}>
            {tSelf("openRegistration")}
          </label>
        </div>
        {isTeam && (
          <div style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input
                id="allowTeamRegistration"
                type="checkbox"
                checked={values.allowTeamRegistration ?? false}
                onChange={(e) => setValue("allowTeamRegistration", e.target.checked)}
              />
              <label htmlFor="allowTeamRegistration" className="bg-label" style={{ marginBottom: 0 }}>
                {tSelf("allowTeamRegistration")}
              </label>
            </div>
            {help(tSelf("allowTeamRegistrationHelp"))}
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <input
            id="isInviteOnly"
            type="checkbox"
            checked={values.isInviteOnly ?? false}
            onChange={(e) => setValue("isInviteOnly", e.target.checked)}
          />
          <label htmlFor="isInviteOnly" className="bg-label" style={{ marginBottom: 0 }}>
            {tSelf("inviteOnly")}
          </label>
        </div>
        {/* Invite-token management is a mutating affordance (regenerate /
            revoke) — hide it entirely for read-only visitors. */}
        {!readOnly && values.isInviteOnly && mode === "edit" && initialData?.id && initialData?.publicSlug && (
          <InviteLinkPanel
            tournamentId={initialData.id}
            publicSlug={initialData.publicSlug as string}
            isInviteOnly={true}
            registrationToken={registrationToken ?? null}
            registrationOpen={values.registrationOpen ?? false}
          />
        )}
        {values.isInviteOnly && mode === "create" && (
          <p style={{ color: "var(--bg-muted)", fontSize: "0.6875rem" }}>
            {tSelf("inviteOnlyHelp")}
          </p>
        )}
        <div className="bg-field" style={{ marginTop: 10 }}>
          <label htmlFor="registrationDeadline" className="bg-label">
            {tSelf("registrationDeadline")}
          </label>
          <input
            id="registrationDeadline"
            type="datetime-local"
            className="bg-input"
            {...register("registrationDeadline")}
          />
          {errMsg(errors.registrationDeadline?.message)}
          {help(tSelf("registrationDeadlineHelp"))}
        </div>
        <div className="bg-field" style={{ marginTop: 10 }}>
          <label htmlFor="registrationMaxPlayers" className="bg-label">
            {tSelf("maxPlayers")}
          </label>
          <input
            id="registrationMaxPlayers"
            type="number"
            min={1}
            className="bg-input"
            style={{ maxWidth: 160 }}
            {...register("registrationMaxPlayers", { setValueAs: (v) => (v === "" || v == null ? null : Number(v)) })}
          />
          {errMsg(errors.registrationMaxPlayers?.message)}
          {help(tSelf("maxPlayersHelp"))} {help(tSelf("waitlistHelp"))}
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: "14px 0 0" }}>
          <legend className="bg-label">{tSelf("requiredFields")}</legend>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
            {REGISTRATION_FIELDS.map((field) => (
              <label key={field} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.8125rem" }}>
                <input
                  type="checkbox"
                  data-testid={`require-${field}`}
                  checked={demanded.includes(field)}
                  onChange={(e) => setValue("registrationRequiredFields", REGISTRATION_FIELDS.filter((f) => (f === field ? e.target.checked : demanded.includes(f))))}
                />
                {tPublic(`fields.${field}`)}
              </label>
            ))}
          </div>
          {help(tSelf("requiredFieldsHelp"))}
          {demanded.includes("FIDE_ID") && help(tSelf("fideIdHelp"))}
        </fieldset>
      </div>

      <FeesSection values={values} setValue={setValue} register={register} errors={errors} />

      <div style={{ marginBottom: 18 }}>
        <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tSelf("checkIn")}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            id="checkInEnabled"
            type="checkbox"
            checked={values.checkInEnabled ?? false}
            onChange={(e) => setValue("checkInEnabled", e.target.checked)}
          />
          <label htmlFor="checkInEnabled" className="bg-label" style={{ marginBottom: 0 }}>
            {tSelf("enableCheckIn")}
          </label>
        </div>
      </div>

      <div style={{ marginBottom: 18 }}>
        <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tSelf("resultEntry")}</h3>
        <div className="bg-field">
          <label htmlFor="resultEntryMode" className="bg-label">{tSelf("resultEntryMode")}</label>
          <Select
            value={values.resultEntryMode ?? "ARBITER_APPROVE"}
            onValueChange={(v) =>
              setValue(
                "resultEntryMode",
                v as "ARBITER_APPROVE" | "BOTH_CONFIRM" | "DIRECT_SUBMIT"
              )
            }
            items={{ ARBITER_APPROVE: tSelf("arbiterApprove"), BOTH_CONFIRM: tSelf("bothConfirm"), DIRECT_SUBMIT: tSelf("directSubmit") }}
          >
            <SelectTrigger id="resultEntryMode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ARBITER_APPROVE">
                {tSelf("arbiterApprove")}
              </SelectItem>
              <SelectItem value="BOTH_CONFIRM">
                {tSelf("bothConfirm")}
              </SelectItem>
              <SelectItem value="DIRECT_SUBMIT">
                {tSelf("directSubmit")}
              </SelectItem>
            </SelectContent>
          </Select>
          {help(tSelf("resultEntryHelp"))}
        </div>
      </div>

      <SelfServiceOnlineSection
        values={values}
        setValue={setValue}
        register={register}
        errors={errors}
        onlineLocked={onlineLocked}
      />

      <div>
        <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tSelf("backup")}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            id="autoBackup"
            type="checkbox"
            checked={values.autoBackup ?? true}
            onChange={(e) => setValue("autoBackup", e.target.checked)}
          />
          <label htmlFor="autoBackup" className="bg-label" style={{ marginBottom: 0 }}>
            {tSelf("enableAutoBackup")}
          </label>
        </div>
        {help(tSelf("autoBackupHelp"))}
      </div>
    </div>
  );
}
