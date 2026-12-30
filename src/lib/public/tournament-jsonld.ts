/**
 * schema.org data of the public tournament page and the home page: what a
 * search engine may show beside the link. Only facts the page itself shows.
 */
export interface TournamentJsonLdInput {
  name: string;
  /** Absolute URL of the tournament's public page. */
  url: string;
  dateFrom: Date | null;
  dateTo: Date | null;
  location: string | null;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/** null without a start date: schema.org asks an event for one. */
export function buildTournamentJsonLd({ name, url, dateFrom, dateTo, location }: TournamentJsonLdInput) {
  if (!dateFrom) return null;
  return {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name,
    url,
    sport: "Chess",
    startDate: day(dateFrom),
    ...(dateTo ? { endDate: day(dateTo) } : {}),
    ...(location ? { location: { "@type": "Place", name: location, address: location } } : {}),
  };
}

export function buildWebsiteJsonLd({ url, description }: { url: string; description: string }) {
  return { "@context": "https://schema.org", "@type": "WebSite", name: "OpenPairing", url, description };
}
