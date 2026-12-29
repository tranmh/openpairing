import { describe, expect, it } from "vitest";
import { buildServerEnv } from "../launcher/server-env";

// Phase 2b: the launcher hands its version to the server, so the /download
// page of the offline profile shows the version that runs.
describe("buildServerEnv: OPENPAIRING_VERSION", () => {
  const base = { platform: "linux" as const, appDir: "/h/app", dataDir: "/h/data", tmpDir: "/h/tmp", port: 3001 };

  it("is the binary's version when given", () => {
    expect(buildServerEnv({ ...base, parent: {}, version: "0.1.0-6c95af9" }).OPENPAIRING_VERSION).toBe("0.1.0-6c95af9");
  });

  it("is never taken from the shell", () => {
    expect(buildServerEnv({ ...base, parent: { OPENPAIRING_VERSION: "spoofed" } }).OPENPAIRING_VERSION).toBeUndefined();
    expect(buildServerEnv({ ...base, parent: { OPENPAIRING_VERSION: "spoofed" }, version: "0.1.0-6c95af9" }).OPENPAIRING_VERSION).toBe("0.1.0-6c95af9");
  });
});
