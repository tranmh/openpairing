"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { putAppSetting, type RuntimeSettingState } from "./runtime-settings-api";
import { needsConfirmation } from "./runtime-settings-logic";

/**
 * Admin → System, "Runtime settings" (SUPER_ADMIN): the admin-alerts switch
 * (`notify.adminEnabled`, src/lib/app-settings.ts). The stored value overrides
 * ADMIN_NOTIFICATION_ENABLED; "use server default" deletes it again. A change
 * that switches alerts off asks first. After a save the route refreshes, so
 * the alerts-off banner of the admin layout (a Server Component) follows.
 */
export function RuntimeSettingsCard({ initial }: { initial: RuntimeSettingState }) {
  const t = useTranslations("admin.settings");
  const router = useRouter();
  const describedBy = useId();
  const [setting, setSetting] = useState(initial);
  /** The change waiting for the confirmation: a value, or null = server default. */
  const [pending, setPending] = useState<{ value: boolean | null } | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (value: boolean | null) => {
    setPending(null);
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

  /** Ask first when the change switches alerts off; else save. */
  const change = (value: boolean | null) => {
    const to = value ?? setting.environmentValue;
    if (needsConfirmation(setting.key, setting.value, to)) {
      setPending({ value });
      return;
    }
    return save(value);
  };

  const on = setting.value;
  const stateLabel = (value: boolean) => (value ? t("adminAlertsOn") : t("adminAlertsOff"));

  return (
    <section>
      <h2 className="text-lg font-semibold mb-3">{t("title")}</h2>
      <p className="text-sm text-stone-600 dark:text-stone-400 mb-2">{t("hint")}</p>
      <div className="rounded border p-4 text-sm flex flex-wrap items-center justify-between gap-3">
        <div id={describedBy} className="space-y-1 min-w-0">
          <div className="font-medium">{t("adminAlerts")}</div>
          <p className="text-stone-600 dark:text-stone-400">{t("adminAlertsHint")}</p>
          <p className="flex items-center gap-2">
            <span
              className={`inline-block w-2 h-2 rounded-full ${on ? "bg-green-500" : "bg-red-500"}`}
              aria-hidden
            />
            <span
              className={on ? "text-green-800 dark:text-green-300" : "text-red-700 dark:text-red-300"}
            >
              {stateLabel(on)}
            </span>
            <span className="text-stone-600 dark:text-stone-400">
              ({setting.source === "database" ? t("sourceDatabase") : t("sourceEnvironment")})
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {setting.source === "database" ? (
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              data-testid="admin-alerts-use-default"
              onClick={() => change(null)}
            >
              {t("useDefault")} ({stateLabel(setting.environmentValue)})
            </Button>
          ) : null}
          {/* Its name is its visible text (WCAG 2.5.3); the block above describes it. */}
          <Button
            type="button"
            variant={on ? "outline" : "default"}
            aria-describedby={describedBy}
            disabled={saving}
            data-testid="admin-alerts-toggle"
            onClick={() => change(!on)}
          >
            {on ? t("turnOff") : t("turnOn")}
          </Button>
        </div>
      </div>

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmOffTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmOffBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="admin-alerts-confirm-off"
              onClick={() => (pending ? save(pending.value) : undefined)}
            >
              {t("confirmOff")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
