/** The club directory pages are hosted only: a 404 in the offline profile (team leagues, review finding 16). */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import LeagueLayout from "../layout";

afterEach(() => vi.unstubAllEnvs());

describe("league layout", () => {
  it("renders its pages on the hosted server", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    expect(LeagueLayout({ children: "page" })).toBe("page");
  });
  it("404 in the offline profile", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect(() => LeagueLayout({ children: "page" })).toThrow("NEXT_NOT_FOUND");
  });
});
