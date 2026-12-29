/// <reference types="vitest/globals" />
// The official DWZ report's view: super admins only. A direct URL from any other
// role gets a refusal and loads nothing.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/dwz/official/load", () => ({ loadOfficialDwzEvaluation: vi.fn() }));

import { loadOfficialDwzEvaluation } from "@/lib/dwz/official/load";
import { OfficialDwzView } from "../_views/official-dwz-view";

const load = vi.mocked(loadOfficialDwzEvaluation);

const tournament = {
  name: "Open",
  type: "SWISS" as const,
  dateFrom: null,
  dateTo: null,
  location: null,
};

beforeEach(() => vi.clearAllMocks());

describe("OfficialDwzView", () => {
  it("refuses a viewer who is not a super admin, without loading", async () => {
    const node = await OfficialDwzView({
      tournament,
      tournamentId: "t1",
      viewerIsSuperAdmin: false,
      algorithm: "botwinnik",
    });
    const html = renderToStaticMarkup(<>{node}</>);
    expect(html).toContain("reports.officialDwzSuperAdminOnly");
    expect(load).not.toHaveBeenCalled();
  });

  it("loads and renders the evaluation for a super admin, with the chosen algorithm", async () => {
    load.mockResolvedValue({ algorithm: "aljechin", rows: [] });
    const node = await OfficialDwzView({
      tournament,
      tournamentId: "t1",
      viewerIsSuperAdmin: true,
      algorithm: "aljechin",
    });
    const html = renderToStaticMarkup(<>{node}</>);
    expect(load).toHaveBeenCalledWith("t1", "aljechin");
    expect(html).toContain("reports.officialDwzBanner");
    expect(html).not.toContain("reports.officialDwzSuperAdminOnly");
  });
});
