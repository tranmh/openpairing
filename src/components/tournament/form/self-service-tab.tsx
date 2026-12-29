"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { InviteLinkPanel } from "../invite-link-panel";
import { generateSlugForRegistration } from "../registration-slug";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";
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

  return (
    <div className="bg-form-card">
      <h4>{tSelf("title")}</h4>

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
          <p style={{ color: "var(--bg-muted)", fontSize: 11 }}>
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
      </div>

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
