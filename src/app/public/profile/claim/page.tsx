import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/board-grid/page-header";
import { ProfileClaimForm } from "./profile-claim-form";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const tPage = await getTranslations("pageTitle");
  return {
    title: buildPageTitle({ page: tPage("claimProfile") }),
    // A form, one URL per player key: nothing to index.
    robots: { index: false, follow: false },
  };
}

interface PageProps {
  searchParams: Promise<{ key?: string; mode?: "email" | "code" }>;
}

export default async function ProfileClaimPage({ searchParams }: PageProps) {
  const { key, mode } = await searchParams;
  const t = await getTranslations("profileClaim");
  return (
    <div className="bg">
      <PageHeader
        title={t("pageTitle")}
        subtitle={t("pageDescription")}
      />
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 32px" }}>
        <ProfileClaimForm initialKey={key} initialMode={mode ?? "email"} />
      </div>
    </div>
  );
}
