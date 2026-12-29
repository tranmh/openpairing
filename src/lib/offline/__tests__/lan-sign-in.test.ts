/**
 * Phase 4 B: password sign-in from another device — only while the owner
 * allows it, never into an admin-tier account; loopback and the hosted site
 * unchanged.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lanSignInAttemptAllowed, lanSignInRoleAllowed } from "../lan-sign-in";
import { writeLanSettings } from "../lan-settings";
import { PEER_HEADER } from "../request-guard";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "p4-signin-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const req = (peer: string | null) => ({ headers: new Headers(peer ? { [PEER_HEADER]: peer } : {}) });

describe("lan sign-in policy", () => {
  beforeEach(() => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("OPENPAIRING_DATA_DIR", dir);
    vi.stubEnv("OPENPAIRING_LAN", "1");
    writeLanSettings(dir, { arbiterSignIn: false });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("hosted: always allowed (unchanged)", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    expect(lanSignInAttemptAllowed(req("192.168.1.9"))).toBe(true);
    expect(lanSignInRoleAllowed(req("192.168.1.9"), "SUPER_ADMIN")).toBe(true);
  });

  it("loopback: always allowed, the owner included", () => {
    expect(lanSignInAttemptAllowed(req("127.0.0.1"))).toBe(true);
    expect(lanSignInRoleAllowed(req("127.0.0.1"), "ADMIN")).toBe(true);
  });

  it("another device, switch off: refused", () => {
    expect(lanSignInAttemptAllowed(req("192.168.1.9"))).toBe(false);
    expect(lanSignInAttemptAllowed(req(null))).toBe(false);
  });

  it("another device, switch on: arbiters yes, admin tier never", () => {
    writeLanSettings(dir, { arbiterSignIn: true });
    expect(lanSignInAttemptAllowed(req("192.168.1.9"))).toBe(true);
    expect(lanSignInRoleAllowed(req("192.168.1.9"), "ARBITER")).toBe(true);
    expect(lanSignInRoleAllowed(req("192.168.1.9"), "ADMIN")).toBe(false);
    expect(lanSignInRoleAllowed(req("192.168.1.9"), "SUPER_ADMIN")).toBe(false);
  });
});
