import { afterEach, expect, it, vi } from "vitest";
import { canSimulateRounds } from "@/lib/test-copy";

afterEach(() => vi.unstubAllEnvs());

it.each([
  ["development", "on", true],
  ["development", "", false],
  ["production", "on", false],
])("a real tournament in %s with ROUND_SIMULATION=%s: %s", (mode, flag, allowed) => {
  vi.stubEnv("NODE_ENV", mode);
  vi.stubEnv("ROUND_SIMULATION", flag);
  expect(canSimulateRounds({ isTestCopy: false }, "ARBITER")).toBe(allowed);
  expect(canSimulateRounds({ isTestCopy: true }, "ARBITER")).toBe(true);
  expect(canSimulateRounds({ isTestCopy: false }, "ADMIN")).toBe(true);
});
