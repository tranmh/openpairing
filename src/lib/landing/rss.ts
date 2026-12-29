import { Feed } from "feed";

export interface RssTournamentInput {
  id: string;
  name: string;
  publicSlug: string | null;
  status: string;
  type: string;
  location: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  createdAt: Date;
  updatedAt: Date;
  organizer: string | null;
}

export function buildRssFeed(
  tournaments: RssTournamentInput[],
  baseUrl: string,
): string {
  const feed = new Feed({
    title: "OpenPairing — Tournaments",
    description: "New and updated chess tournaments on OpenPairing",
    id: baseUrl,
    link: baseUrl,
    language: "en",
    generator: "OpenPairing",
    copyright: `© ${new Date().getFullYear()} OpenPairing`,
    updated: tournaments[0]?.updatedAt ?? new Date(),
  });

  for (const t of tournaments) {
    const url = `${baseUrl}/public/tournaments/${t.publicSlug ?? t.id}`;
    const dateRange = [t.dateFrom, t.dateTo]
      .filter(Boolean)
      .map((d) => (d as Date).toISOString().slice(0, 10))
      .join(" — ");
    const summaryParts = [
      `Type: ${t.type}`,
      `Status: ${t.status}`,
      t.location ? `Location: ${t.location}` : null,
      dateRange ? `Date: ${dateRange}` : null,
      t.organizer ? `Organizer: ${t.organizer}` : null,
    ].filter(Boolean);
    feed.addItem({
      title: t.name,
      id: url,
      link: url,
      description: summaryParts.join(" · "),
      date: t.updatedAt,
      published: t.createdAt,
    });
  }

  return feed.rss2();
}
