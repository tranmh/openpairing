import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { RatingListTabs } from "@/components/rating-list/rating-list-tabs";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/board-grid/page-header";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("ratingLists") }) };
}

export default async function RatingListsPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const t = await getTranslations("ratingList");

  return (
    <div className="bg">
      <PageHeader title={t("ratingLists")} subtitle={t("ratingListsSubtitle")} />
      <div style={{ padding: "24px 32px" }}>
        <RatingListTabs userRole={session.user.role ?? "PLAYER"} />
      </div>
    </div>
  );
}
