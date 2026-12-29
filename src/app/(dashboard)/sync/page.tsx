import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { isAdminTier } from "@/lib/roles";
import { isOfflineProfile } from "@/lib/offline/profile";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { DemoDataPanel } from "@/components/offline/demo-data-panel";
import { OfflineSyncPage } from "@/components/offline/offline-sync-page";
import { LanCard } from "@/components/offline/lan-card";
import { BackupsCard } from "@/components/offline/backups-card";

export const metadata: Metadata = { title: "Offline & Sync" };

/**
 * Offline & Sync (docs/plans/offline-single-binary.md, Phase 3b, B): the
 * connection to openpairing.org, taking tournaments and events offline,
 * what is on this computer and its sync state, rating lists, backups
 * (Phase 5), demo data.
 * Offline profile only — a 404 on the hosted platform (one guard, before
 * anything else) — and for the local owner (ADMIN).
 */
export default async function OfflinePage() {
  if (!isOfflineProfile()) notFound();
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const role = (session.user as { role?: string }).role ?? "";
  if (!isAdminTier(role)) redirect("/tournaments");
  const t = await getTranslations("offlineBinary");
  const { defaultBinaryContext, listLocalSync, currentConnection } = await import("@/lib/offline/binary-sync");
  const ctx = await defaultBinaryContext(session.user.id);
  const { readHelloState, helloView } = await import("@/lib/offline/hello");
  const initial = { connection: await currentConnection(ctx), entries: await listLocalSync(ctx), hello: helloView(await readHelloState(ctx.client)) };
  const lan = await (await import("@/lib/offline/lan-view")).lanView();
  const backups = await (await import("@/lib/offline/backups/view")).backupsView();
  return (
    <ContentWrapper>
      <div className="space-y-4">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
        </header>
        <LanCard initial={lan} />
        <OfflineSyncPage initial={initial} />
        <BackupsCard initial={backups} />
        <DemoDataPanel isAdmin listEmpty />
      </div>
    </ContentWrapper>
  );
}
