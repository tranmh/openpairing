import { describe, it, expect, vi } from "vitest";
import { LandingViewToggle } from "../landing-view-toggle";

// LandingViewToggle had zero coverage. Hook-free besides useTranslations.
interface ReactEl<P = Record<string, unknown>> {
  type: unknown;
  props: P;
}

describe("LandingViewToggle", () => {
  it("marks the grid button as pressed and 'on' when view=grid", () => {
    const onChange = vi.fn();
    const out = LandingViewToggle({ view: "grid", onChange }) as ReactEl<{
      children: ReactEl<{ className: string; "aria-pressed": boolean; onClick: () => void }>[];
    }>;
    const [gridBtn, mapBtn] = out.props.children;
    expect(gridBtn!.props["aria-pressed"]).toBe(true);
    expect(gridBtn!.props.className).toContain(" on");
    expect(mapBtn!.props["aria-pressed"]).toBe(false);
    expect(mapBtn!.props.className).not.toContain(" on");
  });

  it("marks the map button as pressed and 'on' when view=map", () => {
    const onChange = vi.fn();
    const out = LandingViewToggle({ view: "map", onChange }) as ReactEl<{
      children: ReactEl<{ className: string; "aria-pressed": boolean }>[];
    }>;
    const [gridBtn, mapBtn] = out.props.children;
    expect(mapBtn!.props["aria-pressed"]).toBe(true);
    expect(gridBtn!.props["aria-pressed"]).toBe(false);
  });

  it("clicking the grid button calls onChange('grid') regardless of current view", () => {
    const onChange = vi.fn();
    const out = LandingViewToggle({ view: "map", onChange }) as ReactEl<{
      children: ReactEl<{ onClick: () => void }>[];
    }>;
    out.props.children[0]!.props.onClick();
    expect(onChange).toHaveBeenCalledWith("grid");
  });

  it("clicking the map button calls onChange('map')", () => {
    const onChange = vi.fn();
    const out = LandingViewToggle({ view: "grid", onChange }) as ReactEl<{
      children: ReactEl<{ onClick: () => void }>[];
    }>;
    out.props.children[1]!.props.onClick();
    expect(onChange).toHaveBeenCalledWith("map");
  });

  it("the group's aria-label composes both view labels", () => {
    const out = LandingViewToggle({ view: "grid", onChange: vi.fn() }) as ReactEl<{
      "aria-label": string;
    }>;
    expect(out.props["aria-label"]).toBe("landing.viewGrid / landing.viewMap");
  });
});
