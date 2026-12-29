import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { canManageTournaments } from "@/lib/auth-helpers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EventForm } from "@/components/event/event-form";
import { PageHeader } from "@/components/board-grid/page-header";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("eventNew") }) };
}

export default async function NewEventPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?next=/events/new");
  // The same refusal as /tournaments/new (decision 2026-12-13, open-issues A10).
  const role = (session.user as { role?: string }).role ?? "";
  if (!canManageTournaments(role)) redirect("/tournaments");

  const t = await getTranslations("event");

  return (
    <div className="bg">
      <PageHeader title={t("create")} subtitle={t("eventFieldHelp")} />
      <div style={{ padding: "24px 32px", maxWidth: 820 }}>
        <EventForm mode="create" />
      </div>
    </div>
  );
}
