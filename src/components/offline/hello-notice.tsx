"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import type { HelloView } from "@/lib/offline/hello";
import { putHello } from "./hello-api";

/**
 * The daily hello on the tournaments page and the Offline & Sync page (docs/
 * plans/offline-single-binary.md, Phase 3c): the first-start notice of what
 * the app sends (not a dialog: a note beside the demo-data card, "Got it"
 * closes it for good), and "update available" when the last hello named a
 * newer release (dismissed per version).
 */
export function HelloNotice({ initial }: { initial: HelloView }) {
  const t = useTranslations("offlineHello");
  const [view, setView] = useState(initial);

  async function save(body: { disclosureSeen?: true; dismissedVersion?: string }) {
    try {
      const r = await putHello(body);
      if (!r.ok) {
        toast.error(r.error || t("saveFailed"));
        return;
      }
      setView(r.data.hello);
    } catch {
      toast.error(t("saveFailed"));
    }
  }

  if (view.disclosureSeen && !view.update) return null;
  return (
    <div className="mb-6 space-y-3">
      {view.update ? (
        <section role="status" aria-labelledby="hello-update-title" className="rounded-md border border-blue-300 bg-blue-50 p-3 text-sm text-blue-950 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-50" data-testid="hello-update">
          <h2 id="hello-update-title" className="font-medium">
            {t("update.title", { version: view.update.version })}
          </h2>
          <p>{t("update.text", { current: view.appVersion })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {view.update.downloadUrl ? (
              <a href={view.update.downloadUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ size: "sm" })} data-testid="hello-update-download">
                <Download className="size-4" aria-hidden="true" />
                {t("update.download")}
              </a>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => save({ dismissedVersion: view.update!.version })} data-testid="hello-update-dismiss">
              {t("update.dismiss")}
            </Button>
          </div>
        </section>
      ) : null}
      {!view.disclosureSeen ? (
        <section aria-labelledby="hello-notice-title" className="rounded-md border p-3 text-sm" data-testid="hello-notice">
          <h2 id="hello-notice-title" className="flex items-center gap-2 font-medium">
            <Info className="size-4" aria-hidden="true" />
            {t("notice.title")}
          </h2>
          <p className="mt-1 text-muted-foreground">{t("notice.text")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button size="sm" onClick={() => save({ disclosureSeen: true })} data-testid="hello-notice-ok">
              {t("notice.ok")}
            </Button>
            <Link href="/sync" className="underline">
              {t("notice.settings")}
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}
