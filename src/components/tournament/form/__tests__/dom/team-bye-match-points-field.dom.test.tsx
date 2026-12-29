// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * The bye field reads the division's whole scoring (Phase 2b review finding
 * 8): with a league win of 3 match points a stored bye of 3 is a won match —
 * kept, not rewritten to 2 (which the schema, validating against the same
 * overrides, would then refuse).
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { renderDom } from "@/test/dom";
import { TeamByeMatchPointsField } from "../../team-bye-match-points-field";

describe("TeamByeMatchPointsField", () => {
  it("a league's 3-point win: the stored 3 stays", () => {
    const onChange = vi.fn();
    renderDom(
      <TeamByeMatchPointsField
        value={3}
        scoring={{ pairingsAccordingTo: "MATCH_POINTS_2_1_0", leagueMatchPointsWin: 3 }}
        boardCount={8}
        onChange={onChange}
      />,
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("without the override 3 is no outcome of 2-1-0: moved to the win's 2", () => {
    const onChange = vi.fn();
    renderDom(<TeamByeMatchPointsField value={3} scoring={{ pairingsAccordingTo: "MATCH_POINTS_2_1_0" }} boardCount={8} onChange={onChange} />);
    expect(onChange).toHaveBeenCalledWith(2);
  });
});
