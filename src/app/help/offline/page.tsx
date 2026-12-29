import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { offlineGuideFor } from "./guide-content";
import { OfflineGuideView } from "./offline-guide";

export async function generateMetadata(): Promise<Metadata> {
  const { guide } = offlineGuideFor(await getLocale());
  return { title: guide.title, description: guide.intro };
}

/** `/help/offline`: the user guide of the offline version (docs/plans/offline-single-binary.md, Phase 5 F). */
export default async function OfflineGuidePage() {
  const { guide, lang, translated } = offlineGuideFor(await getLocale());
  return <OfflineGuideView guide={guide} lang={lang} translated={translated} />;
}
