/**
 * `PUT /api/admin/settings` of the "Runtime settings" card (Admin → System).
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { AppSettingPut } from "@/lib/validations/app-settings";

/** One setting as `GET/PUT /api/admin/settings` answer it. */
export interface RuntimeSettingState {
  key: AppSettingPut["key"];
  value: boolean;
  source: "database" | "environment";
  environmentValue: boolean;
}

/** `value: null`: back to the server default (the environment decides). */
export function putAppSetting(
  key: AppSettingPut["key"],
  value: AppSettingPut["value"],
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<{ setting: RuntimeSettingState; changed: boolean }>> {
  return apiFetch<{ setting: RuntimeSettingState; changed: boolean }>("/api/admin/settings", {
    method: "PUT",
    body: { key, value },
    fetchImpl,
  });
}
