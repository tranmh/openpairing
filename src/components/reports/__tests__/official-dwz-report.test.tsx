/// <reference types="vitest/globals" />
// The official DWZ evaluation report (src/lib/dwz/official/): rendered from
// the real adapter's output, with its mandatory banner (approximated
// probability table; the binding evaluation is the DSB's).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OfficialDwzReport } from "../official-dwz-report";
import { evaluateOfficialDwz, type OfficialDwzInput } from "@/lib/dwz/official/evaluate-tournament";

const tournament = {
  name: "Stadtmeisterschaft",
  type: "SWISS",
  dateFrom: new Date("2026-05-01T00:00:00Z"),
  dateTo: new Date("2026-05-10T00:00:00Z"),
  location: "Altbach",
};

const p = (id: string, name: string, rating: number, birthDate: Date | null = new Date("1980-01-01T00:00:00Z")) => ({
  id,
  name,
  ratingNational: rating,
  ratingNationalAtStart: null,
  dwzIndex: rating > 0 ? 12 : null,
  birthDate,
});

/** The Go fixture's newcomer (½ / 5 against 1100s → 790) and a one-game newcomer. */
const input: OfficialDwzInput = {
  referenceDate: tournament.dateTo,
  players: [
    p("n", "Nora Neu", 0),
    p("a", "Anton A", 1100),
    p("b", "Berta B", 1100),
    p("c", "Carl C", 1100),
    p("d", "Dora D", 1100),
    p("e", "Emil E", 1100),
    p("u", "Udo Ungewertet", 0, null),
  ],
  games: [
    { round: 1, whitePlayerId: "n", blackPlayerId: "a", result: "DRAW" },
    { round: 2, whitePlayerId: "b", blackPlayerId: "n", result: "WHITE_WIN" },
    { round: 3, whitePlayerId: "n", blackPlayerId: "c", result: "BLACK_WIN" },
    { round: 4, whitePlayerId: "d", blackPlayerId: "n", result: "WHITE_WIN" },
    { round: 5, whitePlayerId: "n", blackPlayerId: "e", result: "BLACK_WIN" },
    { round: 5, whitePlayerId: "u", blackPlayerId: "a", result: "WHITE_WIN" },
  ],
};

function render(algorithm: "botwinnik" | "aljechin" = "botwinnik"): string {
  return renderToStaticMarkup(
    <OfficialDwzReport tournament={tournament} evaluation={evaluateOfficialDwz(input, algorithm)} />,
  );
}

describe("OfficialDwzReport", () => {
  it("always shows the banner: experimental, unverified engine; the DSB's evaluation is binding", () => {
    const html = render();
    expect(html).toContain('role="note"');
    expect(html).toContain("reports.officialDwzBanner");
    expect(html).toContain("reports.officialDwzReadOnly");
  });

  it("shows the preview's new rating beside the engine's, for comparison", () => {
    const html = render();
    expect(html).toContain("reports.officialDwzColPreview");
    const row = evaluateOfficialDwz(input, "botwinnik").rows.find((r) => r.playerId === "a")!;
    expect(row.previewNewRating).not.toBeNull();
    expect(html).toContain(`>${row.previewNewRating}<`);
  });

  it("no J column: the engine never applies it", () => {
    expect(render()).not.toContain("reports.officialDwzColJHint");
  });

  it("names the algorithm", () => {
    expect(render()).toContain("reports.officialDwzAlgorithmBotwinnik");
    expect(render("aljechin")).toContain("reports.officialDwzAlgorithmAljechin");
  });

  it("one row per evaluated player with old and new rating", () => {
    const html = render();
    expect(html).toContain("Nora Neu");
    expect(html).toContain(">790<");
    expect(html).toContain("1100-12");
    expect(html).toContain("Anton A");
  });

  it("says why a player has no new rating, and flags a missing birth date", () => {
    const html = render();
    expect(html).toContain("Udo Ungewertet");
    expect(html).toContain("reports.officialDwzReasonUnratedNoFirstRating");
    expect(html).toContain("reports.officialDwzBirthDateMissing");
  });

  it("an empty evaluation says so", () => {
    const html = renderToStaticMarkup(
      <OfficialDwzReport tournament={tournament} evaluation={{ algorithm: "botwinnik", rows: [] }} />,
    );
    expect(html).toContain("reports.officialDwzEmpty");
    expect(html).toContain("reports.officialDwzBanner");
  });
});
