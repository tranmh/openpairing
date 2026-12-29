import { describe, it, expect, vi, beforeEach } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { useCountUp } from "@/hooks/use-count-up";
import { AnimatedStatNumber } from "../animated-stat-number";

/**
 * AnimatedStatNumber counts a stat up to its value: each frame shows the
 * count-up's current integer, the title always the final value.
 */
vi.mock("@/hooks/use-count-up", () => ({ useCountUp: vi.fn() }));

type Span = ReactElement<{ title: string; children: string }>;

beforeEach(() => {
  vi.mocked(useCountUp).mockReset();
});

describe("AnimatedStatNumber", () => {
  it("drives the value through useCountUp: the frame shows its current value, the title the final one", () => {
    vi.mocked(useCountUp).mockReturnValue(7);
    const span = AnimatedStatNumber({ value: 9, format: (n) => `#${n}` }) as Span;
    expect(useCountUp).toHaveBeenCalledWith(9);
    expect(isValidElement(span)).toBe(true);
    expect(span.props.children).toBe("#7");
    expect(span.props.title).toBe("#9");
  });

  it("falls back to toLocaleString when no format is provided", () => {
    vi.mocked(useCountUp).mockReturnValue(1234);
    const span = AnimatedStatNumber({ value: 56789 }) as Span;
    expect(span.props.children).toBe((1234).toLocaleString());
    expect(span.props.title).toBe((56789).toLocaleString());
  });
});
