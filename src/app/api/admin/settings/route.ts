import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import {
  APP_SETTING_KEYS,
  forgetSetting,
  readSettingState,
  readStoredSetting,
  serializeSetting,
  writeSetting,
} from "@/lib/app-settings";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { appSettingPutSchema } from "@/lib/validations/app-settings";
import { authed, parseBody, route } from "@/lib/api/route";

// The runtime settings (src/lib/app-settings.ts). SUPER_ADMIN only, like the
// rest of Admin → System: turning admin alerts off silences the 5xx alerting.

/** The audit's marker for "no stored value: the environment decides". */
const ENVIRONMENT = "environment";

export const GET = route(
  "GET /api/admin/settings",
  { ns: "apiError" },
  async () => {
    authed(await requireSuperAdmin());
    const settings = await Promise.all(
      APP_SETTING_KEYS.map((key) => readSettingState(key, { fresh: true })),
    );
    return NextResponse.json({ settings });
  },
);

/**
 * `{ key, value }` stores a value; `value: null` deletes it (the environment
 * decides again). The stored value before is read inside the transaction, the
 * write and its SYSTEM_SETTING_CHANGED entry commit together (a failed audit
 * changes nothing), and a PUT that changes nothing writes nothing.
 */
export const PUT = route(
  "PUT /api/admin/settings",
  { ns: "apiError" },
  async (request) => {
    const { user } = authed(await requireSuperAdmin());
    const { key, value } = await parseBody(request, appSettingPutSchema, {
      ns: "apiError",
      key: "validationFailed",
    });

    const after = value === null ? null : serializeSetting(key, value);
    const changed = await db.$transaction(async (tx) => {
      const before = await readStoredSetting(key, tx);
      if (before === after) return false;
      await writeSetting(key, value, tx);
      await logAdminAudit(
        {
          type: "SYSTEM_SETTING_CHANGED",
          actor: { id: user.id, email: user.email },
          payload: { key, before: before ?? ENVIRONMENT, after: after ?? ENVIRONMENT },
        },
        tx,
      );
      return true;
    });
    forgetSetting(key);

    const setting = await readSettingState(key, { fresh: true });
    return NextResponse.json({ setting, changed });
  },
);
