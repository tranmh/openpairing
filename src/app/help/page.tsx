import { getLocale } from "next-intl/server";
import { PRODUCTION_BASE_URL } from "@/lib/url/server-base-url";
import { helpContentForLocale } from "./resolve-content";
import { HelpPage } from "./help-page";
import { OfflineDownloadCard } from "./offline-download-card";

export default async function HelpRootPage() {
  const locale = await getLocale();
  const content = helpContentForLocale(locale);
  // The public MCP setup snippets always point at the canonical public server
  // (https://openpairing.org), in every environment — copied configs must
  // never contain a dev/staging host such as localhost.
  return <HelpPage content={content} origin={PRODUCTION_BASE_URL} after={<OfflineDownloadCard />} />;
}
