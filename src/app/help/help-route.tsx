import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { PRODUCTION_BASE_URL } from "@/lib/url/server-base-url";
import { helpGroup, type HelpAudience } from "./audiences";
import { HelpPage } from "./help-page";
import { helpContentForLocale } from "./resolve-content";

/** One of the four help pages, in the reader's language. */
export async function renderHelp(audience: HelpAudience, { query, after }: { query?: string; after?: ReactNode } = {}) {
  const content = helpContentForLocale(await getLocale());
  const t = await getTranslations("helpPage");
  const tc = await getTranslations("common");
  // The public MCP setup snippets always point at the canonical public server
  // (https://openpairing.org), in every environment — copied configs must
  // never contain a dev/staging host such as localhost.
  return (
    <HelpPage
      content={content}
      origin={PRODUCTION_BASE_URL}
      audience={audience}
      query={query}
      labels={{ search: tc("search"), noResults: t("noResults") }}
      after={after}
    />
  );
}

export async function helpMetadata(audience: HelpAudience): Promise<Metadata> {
  const content = helpContentForLocale(await getLocale());
  const t = await getTranslations("pageTitle");
  const { title, sections } = helpGroup(content, audience);
  return {
    title: buildPageTitle({ page: `${t("help")}: ${title}` }),
    description: sections.map((s) => s.title).join(", ").slice(0, 155),
  };
}
