import { describe, expect, it } from "vitest";
import { buildTournamentJsonLd } from "../tournament-jsonld";

const base = { name: "Stadtmeisterschaft", url: "https://openpairing.org/public/tournaments/stadt", location: "Ulm" };

describe("buildTournamentJsonLd", () => {
  it("names the event with plain days and its place", () => {
    const data = buildTournamentJsonLd({ ...base, dateFrom: new Date("2026-05-01T00:00:00Z"), dateTo: new Date("2026-05-03T00:00:00Z") });
    expect(data).toMatchObject({ "@type": "SportsEvent", startDate: "2026-05-01", endDate: "2026-05-03", location: { name: "Ulm" } });
  });

  it("leaves out what is not known, and the whole block without a start date", () => {
    const data = buildTournamentJsonLd({ ...base, location: null, dateFrom: new Date("2026-05-01T00:00:00Z"), dateTo: null });
    expect(data).not.toHaveProperty("endDate");
    expect(data).not.toHaveProperty("location");
    expect(buildTournamentJsonLd({ ...base, dateFrom: null, dateTo: null })).toBeNull();
  });
});
