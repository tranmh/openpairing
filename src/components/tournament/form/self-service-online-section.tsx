"use client";

import { useTranslations } from "next-intl";
import { MAX_BASE_MINUTES, MAX_INCREMENT_SECONDS, MIN_BASE_MINUTES } from "@/lib/online/clock";
import type { TournamentFormSectionProps } from "./form-context";
import { errMsg, help } from "./field-helpers";

/**
 * Self-service tab, "Online play" (docs/plans/online-play.md): every game of
 * the tournament played in the browser, one time control, the chat switch.
 * `onlineLocked` (`isOnlineSettingsLocked`, settings-locks.ts) greys out the
 * switch and the time control while a game runs or is paused, as the
 * settings PUT refuses them then (ONLINE_SETTINGS_LOCKED); the chat switch
 * stays free.
 */
export function SelfServiceOnlineSection({
  values,
  setValue,
  register,
  errors,
  onlineLocked,
}: Pick<TournamentFormSectionProps, "values" | "setValue" | "register" | "errors"> & { onlineLocked: boolean }) {
  const tOnline = useTranslations("selfService.online");
  const enabled = values.onlinePlay ?? false;

  return (
    <div style={{ marginBottom: 18 }} data-testid="online-play-section">
      <h3 className="bg-h3 acc" style={{ marginBottom: 12 }}>{tOnline("title")}</h3>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input
          id="onlinePlay"
          type="checkbox"
          role="switch"
          aria-checked={enabled}
          checked={enabled}
          disabled={onlineLocked}
          aria-describedby="onlinePlayHelp"
          onChange={(e) => setValue("onlinePlay", e.target.checked)}
        />
        <label htmlFor="onlinePlay" className="bg-label" style={{ marginBottom: 0 }}>
          {tOnline("enable")}
        </label>
      </div>
      <div id="onlinePlayHelp">{help(tOnline("enableHelp"))}</div>
      {onlineLocked && <div data-testid="online-play-locked">{help(tOnline("lockedWhileGamesRun"))}</div>}

      {enabled && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            <div className="bg-field">
              <label htmlFor="onlineBaseMinutes" className="bg-label">
                {tOnline("baseMinutes")}
              </label>
              <input
                id="onlineBaseMinutes"
                type="number"
                min={MIN_BASE_MINUTES}
                max={MAX_BASE_MINUTES}
                step={1}
                className="bg-input"
                style={{ width: 128 }}
                disabled={onlineLocked}
                {...register("onlineBaseMinutes", { valueAsNumber: true })}
              />
              {errMsg(errors.onlineBaseMinutes?.message)}
              {help(tOnline("baseMinutesHelp", { min: MIN_BASE_MINUTES, max: MAX_BASE_MINUTES }))}
            </div>
            <div className="bg-field">
              <label htmlFor="onlineIncrementSeconds" className="bg-label">
                {tOnline("incrementSeconds")}
              </label>
              <input
                id="onlineIncrementSeconds"
                type="number"
                min={0}
                max={MAX_INCREMENT_SECONDS}
                step={1}
                className="bg-input"
                style={{ width: 128 }}
                disabled={onlineLocked}
                {...register("onlineIncrementSeconds", { valueAsNumber: true })}
              />
              {errMsg(errors.onlineIncrementSeconds?.message)}
              {help(tOnline("incrementSecondsHelp", { max: MAX_INCREMENT_SECONDS }))}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
            <input
              id="onlineChatEnabled"
              type="checkbox"
              role="switch"
              aria-checked={values.onlineChatEnabled ?? true}
              checked={values.onlineChatEnabled ?? true}
              aria-describedby="onlineChatEnabledHelp"
              onChange={(e) => setValue("onlineChatEnabled", e.target.checked)}
            />
            <label htmlFor="onlineChatEnabled" className="bg-label" style={{ marginBottom: 0 }}>
              {tOnline("chat")}
            </label>
          </div>
          <div id="onlineChatEnabledHelp">{help(tOnline("chatHelp"))}</div>
        </div>
      )}
    </div>
  );
}
