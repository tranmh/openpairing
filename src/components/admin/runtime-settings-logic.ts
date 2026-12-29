import type { AppSettingPut } from "@/lib/validations/app-settings";

/**
 * Does a change of a setting from the value in effect `from` to `to` ask for
 * a confirmation first? Switching the admin alerts from on to off silences
 * the 5xx / job-failure alerting, so it does — by the toggle or by going back
 * to a server default that is off. Anything else does not.
 */
export function needsConfirmation(
  key: AppSettingPut["key"],
  from: boolean,
  to: boolean,
): boolean {
  return key === "notify.adminEnabled" && from && !to;
}
