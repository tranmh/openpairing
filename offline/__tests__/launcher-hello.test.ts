/**
 * Phase 3c: `--no-hello` switches the daily hello off for the server child
 * (`OPENPAIRING_HELLO=off`); the variables of the hello pass through; the
 * help names the option in both languages.
 */
import { describe, expect, it } from "vitest";
import { parseArgs } from "../launcher/args";
import { buildServerEnv } from "../launcher/server-env";
import { helpText } from "../launcher/messages";

const base = { appDir: "/h/app-1", dataDir: "/h/data", tmpDir: "/h/tmp", port: 3001, platform: "linux" as const };

describe("--no-hello", () => {
  it("is read; absent by default", () => {
    expect(parseArgs(["--no-hello"])).toMatchObject({ command: "run", noHello: true });
    expect(parseArgs([])).not.toHaveProperty("noHello");
  });
  it("sets OPENPAIRING_HELLO=off for the server, over the parent's value", () => {
    expect(buildServerEnv({ ...base, parent: { OPENPAIRING_HELLO: "on" }, noHello: true }).OPENPAIRING_HELLO).toBe("off");
  });
  it("without it, the parent's OPENPAIRING_HELLO / OPENPAIRING_SERVER_URL pass through, nothing set otherwise", () => {
    const env = buildServerEnv({ ...base, parent: { OPENPAIRING_HELLO: "off", OPENPAIRING_SERVER_URL: "https://club.example" } });
    expect(env.OPENPAIRING_HELLO).toBe("off");
    expect(env.OPENPAIRING_SERVER_URL).toBe("https://club.example");
    expect(buildServerEnv({ ...base, parent: {} })).not.toHaveProperty("OPENPAIRING_HELLO");
  });
  it("the help names it in en and de", () => {
    for (const lang of ["en", "de"] as const) expect(helpText("1.0.0", "/l", lang)).toContain("--no-hello");
  });
});
