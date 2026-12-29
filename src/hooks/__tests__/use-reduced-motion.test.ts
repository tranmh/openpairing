import { describe, it, expect, vi, afterEach } from "vitest";
import {
  getReducedMotionSnapshot,
  subscribeReducedMotion,
} from "../use-reduced-motion";

// vitest runs in node (no jsdom), so `window` is undefined by default. We stub
// globalThis.window per-test to exercise both the SSR-safe and browser paths.
const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
  vi.restoreAllMocks();
});

function stubMatchMedia(matches: boolean) {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  const matchMedia = vi.fn(() => ({ matches, addEventListener, removeEventListener }));
  (globalThis as { window?: unknown }).window = { matchMedia };
  return { addEventListener, removeEventListener, matchMedia };
}

describe("getReducedMotionSnapshot", () => {
  it("returns false on the server (no window)", () => {
    delete (globalThis as { window?: unknown }).window;
    expect(getReducedMotionSnapshot()).toBe(false);
  });

  it("returns true when the OS prefers reduced motion", () => {
    stubMatchMedia(true);
    expect(getReducedMotionSnapshot()).toBe(true);
  });

  it("returns false when the OS does not prefer reduced motion", () => {
    stubMatchMedia(false);
    expect(getReducedMotionSnapshot()).toBe(false);
  });
});

describe("subscribeReducedMotion", () => {
  it("is a no-op that returns a cleanup fn on the server", () => {
    delete (globalThis as { window?: unknown }).window;
    const cleanup = subscribeReducedMotion(() => {});
    expect(typeof cleanup).toBe("function");
    expect(() => cleanup()).not.toThrow();
  });

  it("registers and unregisters a change listener", () => {
    const { addEventListener, removeEventListener } = stubMatchMedia(false);
    const cb = () => {};
    const cleanup = subscribeReducedMotion(cb);
    expect(addEventListener).toHaveBeenCalledWith("change", cb);
    cleanup();
    expect(removeEventListener).toHaveBeenCalledWith("change", cb);
  });
});
