import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { helpContentForLocale } from "./resolve-content";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const content = helpContentForLocale(locale);
  const t = await getTranslations("pageTitle");
  return {
    title: buildPageTitle({ page: t("help") }),
    description: content.pageSubtitle,
  };
}

export default function HelpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="bg">
      <Navbar variant="public" />
      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          padding: "32px 32px 48px",
        }}
      >
        {children}
      </div>
    </div>
  );
}
