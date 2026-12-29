"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/** Other tab: school tournament flag and Chess960 / Fischer Random. */
export function OtherSchoolChess960Section({
  values,
  setValue,
  errors,
  chess960Locked,
}: TournamentFormSectionProps & { chess960Locked: boolean }) {
  const t = useTranslations("tournament");
  const t960 = useTranslations("chess960");

  return (
    <>
      {/* School tournament (Schülerturnier / SSGT) */}
      <div className="bg-field" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            id="isSchoolTournament"
            type="checkbox"
            checked={values.isSchoolTournament ?? false}
            onChange={(e) => setValue("isSchoolTournament", e.target.checked)}
          />
          <label htmlFor="isSchoolTournament" className="bg-label" style={{ marginBottom: 0 }}>
            {t("schoolTournament")}
          </label>
        </div>
        {help(t("schoolTournamentHint"))}
      </div>

      {/* Chess960 / Fischer Random */}
      <div className="bg-field" style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            id="chess960"
            type="checkbox"
            checked={values.chess960 ?? false}
            disabled={chess960Locked}
            onChange={(e) => {
              setValue("chess960", e.target.checked);
              // Clear the preset SP when disabling — otherwise the
              // cross-field Zod rule blocks submit.
              if (!e.target.checked) {
                setValue("chess960Sp", null);
              }
            }}
          />
          <label htmlFor="chess960" className="bg-label" style={{ marginBottom: 0 }}>
            {t960("enableLabel")}
          </label>
        </div>
        {help(t960("enableHelp"))}
        {chess960Locked && help(t960("lockedAfterStart"))}
        {(values.chess960 ?? false) && (
          <div
            className="bg-field"
            style={{ marginTop: 10, paddingLeft: 14, borderLeft: "2px solid var(--bg-rule2)" }}
          >
            <label className="bg-label">{t960("modeLabel")}</label>
            <Select
              value={values.chess960Mode ?? "ROUND"}
              onValueChange={(v) => {
                setValue("chess960Mode", v as TournamentFormValues["chess960Mode"]);
                if (v !== "TOURNAMENT") setValue("chess960Sp", null);
              }}
              items={{
                ROUND: t960("mode_ROUND"),
                TOURNAMENT: t960("mode_TOURNAMENT"),
                GAME: t960("mode_GAME"),
              }}
            >
              <SelectTrigger aria-label={t960("modeLabel")} disabled={chess960Locked}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ROUND">{t960("mode_ROUND")}</SelectItem>
                <SelectItem value="TOURNAMENT">{t960("mode_TOURNAMENT")}</SelectItem>
                <SelectItem value="GAME">{t960("mode_GAME")}</SelectItem>
              </SelectContent>
            </Select>
            {help(t960("modeHelp"))}
            {values.chess960Mode === "TOURNAMENT" && (
              <div style={{ marginTop: 10 }}>
                <label htmlFor="chess960Sp" className="bg-label">
                  {t960("spPresetLabel")}
                </label>
                <input
                  id="chess960Sp"
                  type="number"
                  min={0}
                  max={959}
                  step={1}
                  className="bg-input"
                  style={{ width: 128 }}
                  placeholder={t960("spPresetPlaceholder")}
                  disabled={chess960Locked}
                  value={values.chess960Sp ?? ""}
                  onChange={(e) =>
                    setValue(
                      "chess960Sp",
                      e.target.value === ""
                        ? null
                        : Number.parseInt(e.target.value, 10),
                    )
                  }
                />
                {help(t960("spPresetHelp"))}
                {errMsg(errors.chess960Sp?.message)}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
