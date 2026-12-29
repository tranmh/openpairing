"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LanView } from "@/lib/offline/lan-view";
import { putLan } from "./lan-api";

/**
 * Offline & Sync: "Allow other devices on this network" (docs/plans/
 * offline-single-binary.md, Phase 4 A) — the listening switch (applies at
 * the next start: the launcher binds the socket), the address(es) other
 * devices use with a QR code, the preferred address when there are several,
 * and "arbiter sign-in from other devices" (off by default, with the
 * plain-http warning; applies at once).
 */
export function LanCard({ initial }: { initial: LanView }) {
  const t = useTranslations("offlineLan");
  const explainId = useId();
  const warnId = useId();
  const [view, setView] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function save(body: Parameters<typeof putLan>[0]) {
    setSaving(true);
    try {
      const r = await putLan(body);
      if (!r.ok) {
        toast.error(r.error || t("saveFailed"));
        return;
      }
      setView(r.data.lan);
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const stored = view.settings.allowOtherDevices;
  return (
    <Card data-testid="sync-lan">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription id={explainId}>{t("explain")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="flex flex-wrap items-center gap-2" data-testid="sync-lan-state" data-running={view.running ? "true" : "false"}>
          <span className={`inline-block size-2 rounded-full ${view.running ? "bg-green-600" : "bg-stone-400"}`} aria-hidden="true" />
          <span className="font-medium">{view.running ? t("running", { port: view.port }) : t("notRunning")}</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant={stored ? "outline" : "default"}
            aria-describedby={explainId}
            disabled={saving}
            onClick={() => save({ allowOtherDevices: !stored })}
            data-testid="sync-lan-toggle"
          >
            {stored ? t("switchOff") : t("switchOn")}
          </Button>
        </div>
        {view.running && view.portMovedFrom ? (
          <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" data-testid="sync-lan-port-moved">
            {t("portMoved", { from: view.portMovedFrom, port: view.port })}
          </p>
        ) : null}
        {view.restartNeeded ? (
          <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" data-testid="sync-lan-restart">
            {stored ? t("restartToOpen") : t("restartToClose")}
          </p>
        ) : null}

        {view.running ? (
          <section className="space-y-2" aria-labelledby={`${explainId}-addr`}>
            <h3 id={`${explainId}-addr`} className="font-medium">
              {t("addressesTitle")}
            </h3>
            {view.addresses.length === 0 ? (
              <p className="text-muted-foreground">{t("noAddress")}</p>
            ) : (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                {view.qr ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, no optimisation applies
                  <img src={view.qr} alt={t("qrAlt", { url: view.baseUrl ?? "" })} width={160} height={160} className="size-40 shrink-0 rounded border bg-white p-1" data-testid="sync-lan-qr" />
                ) : null}
                <ul className="min-w-0 space-y-1" data-testid="sync-lan-addresses">
                  {view.addresses.map((a) => {
                    const chosen = view.baseUrl === a.url;
                    return (
                      <li key={a.address} className="flex flex-wrap items-center gap-2">
                        <code className="break-all font-mono">{a.url}</code>
                        <span className="text-muted-foreground">
                          {a.interfaceName}
                          {a.virtual ? ` · ${t("virtual")}` : ""}
                        </span>
                        {chosen ? (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{t("printedOnSlips")}</span>
                        ) : view.addresses.length > 1 ? (
                          <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => save({ preferredAddress: a.address })}>
                            {t("useThis")}
                          </Button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <p className="text-muted-foreground">{t("firewall")}</p>
          </section>
        ) : null}

        <section className="space-y-2 border-t pt-3">
          <h3 className="font-medium">{t("arbiterTitle")}</h3>
          <p id={warnId} className="flex gap-2 text-muted-foreground">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>{t("arbiterWarning")}</span>
          </p>
          <p data-testid="sync-lan-arbiter-state" data-on={view.settings.arbiterSignIn ? "true" : "false"}>
            {view.settings.arbiterSignIn ? t("arbiterOn") : t("arbiterOff")}
          </p>
          <Button
            type="button"
            variant={view.settings.arbiterSignIn ? "outline" : "secondary"}
            aria-describedby={warnId}
            disabled={saving}
            onClick={() => save({ arbiterSignIn: !view.settings.arbiterSignIn })}
            data-testid="sync-lan-arbiter-toggle"
          >
            {view.settings.arbiterSignIn ? t("arbiterSwitchOff") : t("arbiterSwitchOn")}
          </Button>
        </section>
      </CardContent>
    </Card>
  );
}
