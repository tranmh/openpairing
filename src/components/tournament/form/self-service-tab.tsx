"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TournamentFormSectionProps } from "./form-context";
import { help } from "./field-helpers";
import { FeesSection } from "./fees-section";
import { RegistrationSection } from "./registration-section";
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
      <h2>{tSelf("title")}</h2>

      <RegistrationSection
        values={values}
        setValue={setValue}
        register={register}
        errors={errors}
        readOnly={readOnly}
        mode={mode}
        isTeam={isTeam}
        initialData={initialData}
        registrationToken={registrationToken}
      />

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
