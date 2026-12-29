"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { putAppSetting, type RuntimeSettingState } from "./runtime-settings-api";

/**
 * Admin → System, "Runtime settings" (SUPER_ADMIN): the server half of the
 * offline sync (`offline.syncEnabled`, src/lib/app-settings.ts;
 * docs/plans/offline-single-binary.md, Phase 3a). Off by default: the
 * checkout / push / check-in routes answer 404 while it is off. The stored
 * value overrides OFFLINE_SYNC_ENABLED; "use server default" deletes it.
 * Turning it off asks nothing: a tournament checked out stays locked, and its
 * owner or an admin can still release it once the setting is on again.
 *
 * Phase 3c: the same switch for `offline.statsEnabled` (the offline app's
 * statistics) — `variant="stats"` names it and its test ids; the default is
 * the sync switch, unchanged.
 */
export function OfflineSyncSetting({ initial, variant = "sync" }: { initial: RuntimeSettingState; variant?: "sync" | "stats" }) {
  const t = useTranslations("admin.settings");
  const router = useRouter();
  const describedBy = useId();
  const [setting, setSetting] = useState(initial);
  const [saving, setSaving] = useState(false);

  const save = async (value: boolean | null) => {
    setSaving(true);
    try {
      const res = await putAppSetting(setting.key, value);
      if (!res.ok) {
        toast.error(res.error || t("saveFailed"));
        return;
      }
      setSetting(res.data.setting);
      toast.success(t("saved"));
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const on = setting.value;
  const stateLabel = (value: boolean) => (value ? t("adminAlertsOn") : t("adminAlertsOff"));

  return (
    <div className="rounded border p-4 text-sm flex flex-wrap items-center justify-between gap-3 mt-3">
      <div id={describedBy} className="space-y-1 min-w-0">
        <div className="font-medium">{variant === "stats" ? t("offlineStats") : t("offlineSync")}</div>
        <p className="text-stone-600 dark:text-stone-400">{variant === "stats" ? t("offlineStatsHint") : t("offlineSyncHint")}</p>
        <p className="flex items-center gap-2">
          <span className={`inline-block w-2 h-2 rounded-full ${on ? "bg-green-500" : "bg-stone-400"}`} aria-hidden />
          <span>{stateLabel(on)}</span>
          <span className="text-stone-600 dark:text-stone-400">
            ({setting.source === "database" ? t("sourceDatabase") : t("sourceEnvironment")})
          </span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {setting.source === "database" ? (
          <Button type="button" variant="ghost" disabled={saving} data-testid={`offline-${variant}-use-default`} onClick={() => save(null)}>
            {t("useDefault")} ({stateLabel(setting.environmentValue)})
          </Button>
        ) : null}
        <Button
          type="button"
          variant={on ? "outline" : "default"}
          aria-describedby={describedBy}
          disabled={saving}
          data-testid={`offline-${variant}-toggle`}
          onClick={() => save(!on)}
        >
          {on ? t("turnOff") : t("turnOn")}
        </Button>
      </div>
    </div>
  );
}
