import type { Metadata } from "next";
import { connection } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { DownloadPage } from "@/components/offline/download-page";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { runningOfflineVersion } from "@/lib/offline/downloads/manifest";
import { readDownloadManifest } from "@/lib/offline/downloads/read";
import { downloadView } from "@/lib/offline/downloads/view";
import { isOfflineProfile } from "@/lib/offline/profile";

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  const t = await getTranslations("offlineDownload");
  return { title: buildPageTitle({ page: tPage("download") }), description: t("metaDescription") };
}

/**
 * `/download` — the offline binaries (docs/plans/offline-single-binary.md,
 * Phase 2b). Public, no login. The manifest is read at request time (never
 * prerendered: a deploy replaces it without a new build), from the release
 * directory Caddy serves; the binaries themselves never pass through the app.
 */
export default async function DownloadRoute() {
  await connection();
  const offline = isOfflineProfile();
  const view = downloadView({
    offline,
    runningVersion: offline ? runningOfflineVersion() : null,
    read: offline ? null : await readDownloadManifest(),
  });
  const locale = await getLocale();
  return (
    <div className="bg">
      <Navbar variant="public" />
      <DownloadPage view={view} locale={locale} />
    </div>
  );
}
