import { z } from "zod";

/**
 * PUT /api/admin/settings: one runtime setting (src/lib/app-settings.ts,
 * `APP_SETTINGS`) and its new value. Client-safe, so the key list is written
 * out here; a test keeps it equal to `APP_SETTING_KEYS`.
 */
export const APP_SETTING_KEY_LIST = ["notify.adminEnabled", "offline.syncEnabled", "offline.statsEnabled"] as const;

/** `value: null` deletes the stored value: the environment decides again. */
export const appSettingPutSchema = z.object({
  key: z.enum(APP_SETTING_KEY_LIST),
  value: z.boolean().nullable(),
});

export type AppSettingPut = z.infer<typeof appSettingPutSchema>;
