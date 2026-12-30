import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { helpContentForLocale } from "./resolve-content";
import { BRAND_TITLE_TEMPLATE, buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const content = helpContentForLocale(locale);
  const t = await getTranslations("pageTitle");
  return {
    // An object, not a string: a string would strip " — OpenPairing" from the pages below.
    title: { default: buildPageTitle({ page: t("help") }), template: BRAND_TITLE_TEMPLATE },
    description: content.pageSubtitle,
    // "./" is the page's own path, without its query (the search).
    alternates: { canonical: "./" },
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
