import { OfflineDownloadCard } from "./offline-download-card";
import { renderHelp } from "./help-route";

/** The help for players, parents and trainers; with `?q=` the search over all four help pages. */
export default async function HelpRootPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.slice(0, 80);
  return renderHelp("player", { query, after: <OfflineDownloadCard /> });
}
