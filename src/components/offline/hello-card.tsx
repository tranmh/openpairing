"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { HelloView } from "@/lib/offline/hello";
import { putHello } from "./hello-api";

/**
 * Offline & Sync: "Count this installation and check for updates" (docs/
 * plans/offline-single-binary.md, Phase 3c) — the switch of the daily hello,
 * what exactly it sends, the last contact. Off = no request at all.
 */
export function HelloCard({ initial }: { initial: HelloView }) {
  const t = useTranslations("offlineHello");
  const format = useFormatter();
  const describedBy = useId();
  const [view, setView] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function toggle() {
    setSaving(true);
    try {
      const r = await putHello({ enabled: !view.enabled });
      if (!r.ok) {
        toast.error(r.error || t("saveFailed"));
        return;
      }
      setView(r.data.hello);
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const on = view.enabled && !view.offByLauncher;
  return (
    <Card data-testid="sync-hello">
      <CardHeader>
        <CardTitle>{t("card.title")}</CardTitle>
        <CardDescription id={describedBy}>{t("card.explain")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="flex flex-wrap items-center gap-2" data-testid="sync-hello-state" data-on={on ? "true" : "false"}>
          <span className={`inline-block size-2 rounded-full ${on ? "bg-green-600" : "bg-stone-400"}`} aria-hidden="true" />
          <span className="font-medium">{on ? t("card.on") : t("card.off")}</span>
          <span className="text-muted-foreground">
            {view.lastSuccessAt
              ? t("card.lastContact", { at: format.dateTime(new Date(view.lastSuccessAt), { dateStyle: "medium", timeStyle: "short" }) })
              : t("card.never")}
          </span>
        </p>
        {view.offByLauncher ? <p className="text-muted-foreground">{t("card.offByLauncher")}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant={view.enabled ? "outline" : "default"} aria-describedby={describedBy} disabled={saving} onClick={toggle} data-testid="sync-hello-toggle">
            {view.enabled ? t("card.switchOff") : t("card.switchOn")}
          </Button>
          <Link href="/datenschutz" className="underline">
            {t("card.privacy")}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
