import { describe, it, expect } from "vitest";
import { computeModeToggleTarget } from "../mode-toggle-target";

describe("computeModeToggleTarget — dashboard variant (Public view button)", () => {
  it("on /tournaments → /", () => {
    expect(computeModeToggleTarget("dashboard", "/tournaments")).toBe("/");
  });

  it("on /tournaments/{id} → /public/tournaments/{id}", () => {
    expect(computeModeToggleTarget("dashboard", "/tournaments/abc123")).toBe(
      "/public/tournaments/abc123",
    );
  });

  it("on /tournaments/{id}/players → the public players tab (keeps the viewer's place)", () => {
    expect(computeModeToggleTarget("dashboard", "/tournaments/abc123/players")).toBe(
      "/public/tournaments/abc123/players",
    );
  });

  it("maps every dashboard tab to its public twin", () => {
    const cases: Array<[string, string]> = [
      ["standings", ""], // public standings = tournament landing page
      ["pairings", "/pairings"],
      ["media", "/photos"],
      ["broadcast", "/games"],
      ["registrations", "/register"],
      ["activity", "/activity"],
      ["reports", "/crosstable"],
    ];
    for (const [seg, publicPath] of cases) {
      expect(
        computeModeToggleTarget("dashboard", `/tournaments/abc123/${seg}`),
      ).toBe(`/public/tournaments/abc123${publicPath}`);
    }
  });

  it("tabs without a public twin land on the public landing page", () => {
    for (const seg of ["edit", "backups", "check-in", "teams"]) {
      expect(
        computeModeToggleTarget("dashboard", `/tournaments/abc123/${seg}`),
      ).toBe("/public/tournaments/abc123");
    }
  });

  it("on /rating-lists → /", () => {
    expect(computeModeToggleTarget("dashboard", "/rating-lists")).toBe("/");
  });

  it("on /admin → /", () => {
    expect(computeModeToggleTarget("dashboard", "/admin")).toBe("/");
  });

  it("on /tournaments/new is treated as a tournament-id route — should NOT navigate to public/tournaments/new", () => {
    // Catches the regex bug where /tournaments/new would be matched as id="new".
    expect(computeModeToggleTarget("dashboard", "/tournaments/new")).toBe("/");
  });
});

describe("computeModeToggleTarget — public variant (Manage button)", () => {
  it("on / → /tournaments", () => {
    expect(computeModeToggleTarget("public", "/")).toBe("/tournaments");
  });

  it("on /archive → /tournaments", () => {
    expect(computeModeToggleTarget("public", "/archive")).toBe("/tournaments");
  });

  it("on /public/tournaments/{slug} (index = standings tab) → manage?tab=standings, not the dashboard overview", () => {
    expect(computeModeToggleTarget("public", "/public/tournaments/spring-open")).toBe(
      "/public/tournaments/spring-open/manage?tab=standings",
    );
  });

  it("on /public/tournaments/{slug}/players → manage?tab=players (server redirects into the matching dashboard tab)", () => {
    expect(
      computeModeToggleTarget("public", "/public/tournaments/spring-open/players"),
    ).toBe("/public/tournaments/spring-open/manage?tab=players");
  });

  it("never round-trips 'manage' itself as a tab", () => {
    expect(
      computeModeToggleTarget("public", "/public/tournaments/spring-open/manage"),
    ).toBe("/public/tournaments/spring-open/manage");
  });

  it("on /public/players/{slug} → /tournaments (player profile is not a tournament page)", () => {
    expect(computeModeToggleTarget("public", "/public/players/jane-doe")).toBe(
      "/tournaments",
    );
  });

  it("on /public/events/{slug} → /tournaments (event landing is not a single tournament)", () => {
    expect(computeModeToggleTarget("public", "/public/events/spring-cup")).toBe(
      "/tournaments",
    );
  });
});
