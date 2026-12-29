/**
 * Finding 76: extra certificate authorities reach the server child (the sync
 * client's https), nothing else new does.
 */
import { describe, expect, it } from "vitest";
import { buildServerEnv } from "../launcher/server-env";

describe("buildServerEnv: NODE_EXTRA_CA_CERTS", () => {
  const base = { appDir: "/h/app-1", dataDir: "/h/data", tmpDir: "/h/tmp", port: 3001 };
  it("passes through (Linux and Windows, any case)", () => {
    expect(buildServerEnv({ ...base, platform: "linux", parent: { NODE_EXTRA_CA_CERTS: "/etc/ca.pem" } }).NODE_EXTRA_CA_CERTS).toBe("/etc/ca.pem");
    expect(buildServerEnv({ ...base, platform: "win32", parent: { node_extra_ca_certs: "C:\\op\\ca.pem" } }).node_extra_ca_certs).toBe("C:\\op\\ca.pem");
  });
  it("the TLS switches that would weaken the check still do not", () => {
    const env = buildServerEnv({ ...base, platform: "linux", parent: { NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_OPTIONS: "--use-openssl-ca", SSL_CERT_FILE: "/x" } });
    expect(env.NODE_TLS_REJECT_UNAUTHORIZED).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
    expect(env.SSL_CERT_FILE).toBeUndefined();
  });
});
