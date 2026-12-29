// The printed prize list with category prizes (D6.3) and the rounding note (D6.2).
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PrizeListReport, type PrizeListCategoryEntry } from "../prize-list-report";

const tournament = { name: "Open", type: "SWISS", dateFrom: null, dateTo: null, location: null };
const main = [{ place: 1, playerName: "Anna", rating: 2000, score: 7, amount: 300, currency: "EUR" }];
const categories: PrizeListCategoryEntry[] = [
  { categoryId: "w", categoryName: "Frauen", place: 1, playerName: "Clara", rank: 3, rating: 1700, score: 6, amount: 100, currency: "EUR" },
  { categoryId: "w", categoryName: "Frauen", place: 2, playerName: null, rank: null, rating: 0, score: null, amount: 50, currency: "EUR" },
];

const render = (props: Partial<Parameters<typeof PrizeListReport>[0]>) =>
  renderToStaticMarkup(<PrizeListReport tournament={tournament} entries={main} splitMethod="HORT" {...props} />);

describe("PrizeListReport — category prizes", () => {
  it("no category prizes: no section and no double-prize note (as before)", () => {
    const html = render({});
    expect(html).not.toContain("prize-list-categories");
    expect(html).not.toContain("doublePrizes");
    expect(html).toContain("prizeListReport.distributionMethod");
  });

  it("prints each category prize, an unawarded one with its reason", () => {
    const html = render({ categoryEntries: categories });
    expect(html).toContain("prizeListReport.categoryPrizes");
    expect(html).toContain("Clara");
    expect(html).toContain("100.00 EUR");
    expect(html).toContain("prizeListReport.categoryUnawarded");
    expect(html).toContain("50.00 EUR");
  });

  it.each([
    [undefined, "prizeListReport.doublePrizesNone"],
    ["NONE", "prizeListReport.doublePrizesNone"],
    ["ALLOWED", "prizeListReport.doublePrizesAllowed"],
  ])("double prizes %s → %s", (doublePrizes, key) => {
    expect(render({ categoryEntries: categories, doublePrizes })).toContain(key);
  });

  it.each([
    ["team", "prizeListReport.categoryNotAwardedTeam"],
    ["grouped", "prizeListReport.categoryNotAwardedGrouped"],
  ] as const)("not awarded (%s): the note instead of the table", (reason, key) => {
    const html = render({ categoryNotAwarded: reason });
    expect(html).toContain(key);
    expect(html).not.toContain("prizeListReport.categoryUnawarded");
  });

  it("only category prizes (no place prize): no 'no prizes' message", () => {
    const html = render({ entries: [], categoryEntries: categories });
    expect(html).not.toContain("prizeListReport.noPrizes");
    expect(html).toContain("Clara");
  });

  it("nothing at all: the 'no prizes' message", () => {
    expect(render({ entries: [] })).toContain("prizeListReport.noPrizes");
  });

  it("WHOLE rounding is said; CENT is not", () => {
    expect(render({ rounding: "WHOLE" })).toContain("prizeListReport.roundingWhole");
    expect(render({ rounding: "CENT" })).not.toContain("prizeListReport.roundingWhole");
  });
});
