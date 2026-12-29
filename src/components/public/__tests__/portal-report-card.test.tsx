import { describe, test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PortalReportCard } from "../portal-report-card";

// The personal-report card of a finished tournament's portal (C1).
describe("PortalReportCard", () => {
  test("renders nothing without reports (tournament still running)", () => {
    expect(PortalReportCard({ reports: [] })).toBeNull();
  });

  test("one link per player to the report route, in a titled card", () => {
    const html = renderToStaticMarkup(
      <PortalReportCard
        reports={[
          { playerId: "p1", name: "Anna", href: "/api/public/tournaments/cup/players/p1/report.pdf" },
          { playerId: "p2", name: "Bob <b>", href: "/api/public/tournaments/cup/players/p2/report.pdf" },
        ]}
      />,
    );
    expect(html).toContain("portal.report.title");
    expect(html).toContain("portal.report.hint");
    expect(html).toContain('href="/api/public/tournaments/cup/players/p1/report.pdf"');
    expect(html).toContain('href="/api/public/tournaments/cup/players/p2/report.pdf"');
    expect(html).toContain("Anna");
    expect(html).toContain("Bob &lt;b&gt;");
    // Each link names its player for screen readers.
    expect(html.match(/>portal\.report\.open</g)).toHaveLength(2);
    expect(html.match(/aria-label="portal\.report\.openFor"/g)).toHaveLength(2);
  });
});
