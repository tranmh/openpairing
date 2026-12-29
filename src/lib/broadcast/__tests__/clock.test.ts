import { describe, expect, it } from "vitest";
import { formatClock } from "../clock";

describe("formatClock", () => {
  it("renders null as the dash placeholder", () => {
    expect(formatClock(null)).toBe("–:––");
  });

  it("renders negative seconds as the dash placeholder", () => {
    expect(formatClock(-1)).toBe("–:––");
    expect(formatClock(-3600)).toBe("–:––");
  });

  it("renders exactly zero as 0:00", () => {
    expect(formatClock(0)).toBe("0:00");
  });

  it("pads seconds under a minute", () => {
    expect(formatClock(5)).toBe("0:05");
    expect(formatClock(59)).toBe("0:59");
  });

  it("formats minutes:seconds under an hour, zero-padded", () => {
    expect(formatClock(60)).toBe("1:00");
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(3599)).toBe("59:59");
  });

  it("switches to h:mm:ss at exactly one hour", () => {
    expect(formatClock(3600)).toBe("1:00:00");
    expect(formatClock(3661)).toBe("1:01:01");
  });

  it("handles overflow past several hours without wrapping", () => {
    // 27h 46m 40s — a long game/adjournment clock, must not wrap at 24h.
    expect(formatClock(100_000)).toBe("27:46:40");
  });

  it("truncates fractional seconds instead of rounding", () => {
    expect(formatClock(65.9)).toBe("1:05");
  });
});
