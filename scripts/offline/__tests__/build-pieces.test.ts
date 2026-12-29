/**
 * The pure pieces of the offline binary's build (scripts/offline/):
 * what goes into the app archives, the download pins, the Authenticode
 * removal of the official node.exe.
 */
import { avoidableItems, forbiddenEntries, inCommonArchive, sizeByTopLevel } from "../archive-content";
import { npmIntegrity, pinMismatch, sha256Hex, shasumFor } from "../fetch";
import { readSecurityDirectory, stripAuthenticode } from "../pe";
import { JAVAFO_JAR_SHA256, JRE_MODULES, NODE_VERSION } from "../pins";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CERTIFICATE_FILE, shippedCertificate, signatureState, thirdPartyText } from "../package-binary";
import { DOWNLOAD_URL as JAVAFO_URL, JAVAFO_PAGE, JAVAFO_SHA256 } from "../../install-javafo.mjs";

describe("inCommonArchive", () => {
  it.each([
    ["server.js", true],
    ["package.json", true],
    [".next-offline/server/app/page.js", true],
    [".next-offline/server/app/page.js.nft.json", false],
    [".next-offline/cache/images/x", false],
    ["public/icon.png", true],
    ["node_modules/next/package.json", true],
    ["node_modules/@electric-sql/pglite/package.json", true],
    ["node_modules/@electric-sql/pglite-socket/package.json", false],
    ["node_modules/prisma/build/index.js", false],
    ["node_modules/@prisma/engines/x", false],
    ["node_modules/@prisma/client/x", true],
    ["node_modules/@img/sharp-linux-x64/lib/sharp.node", false],
    ["node_modules/typescript/lib/tsc.js", false],
    ["src/lib/db.ts", false],
    ["docs/plans/x.md", false],
    [".env", false],
    ["admin.yml", false],
  ])("%s → %s", (p, expected) => {
    expect(inCommonArchive(p)).toBe(expected);
  });
});

describe("forbiddenEntries", () => {
  it("catches what must never ship; allows the JaVaFo daemon from src", () => {
    expect(
      forbiddenEntries([
        ".env.local",
        "x/.env",
        "admin.yml",
        "offline-data/db/PG_VERSION",
        "docs/a.md",
        "e2e/x.ts",
        "bin/bbpPairings",
        "node_modules/foo/__tests__/a.js",
        "node_modules/foo/a.test.js",
        "node_modules/playwright-core/index.js",
        "src/lib/db.ts",
        "src/lib/pairing/JaVaFoDaemon.class",
        "src/lib/pairing/JaVaFoDaemon.java",
        "server.js",
        "node_modules/dotenv/lib/main.js",
      ]),
    ).toEqual([
      ".env.local",
      "x/.env",
      "admin.yml",
      "offline-data/db/PG_VERSION",
      "docs/a.md",
      "e2e/x.ts",
      "bin/bbpPairings",
      "node_modules/foo/__tests__/a.js",
      "node_modules/foo/a.test.js",
      "node_modules/playwright-core/index.js",
      "src/lib/db.ts",
    ]);
  });
});

describe("content report", () => {
  const entries = [
    { path: "node_modules/@aws-sdk/client-s3/a.js", size: 100 },
    { path: "node_modules/next/a.js", size: 300 },
    { path: "node_modules/next/b.js.map", size: 50 },
    { path: ".next-offline/server/a.js", size: 200 },
    { path: "server.js", size: 5 },
  ];
  it("sizes by top level, scoped packages kept together, biggest first", () => {
    expect([...sizeByTopLevel(entries)]).toEqual([
      ["node_modules/next", 350],
      [".next-offline/server", 200],
      ["node_modules/@aws-sdk/client-s3", 100],
      ["server.js", 5],
    ]);
  });
  it("lists the avoidable items with their sizes", () => {
    const items = avoidableItems(entries);
    expect(items[0]).toMatchObject({ item: "@aws-sdk / @smithy (S3 client)", bytes: 100 });
    expect(items.find((i) => i.item.startsWith("source maps"))?.bytes).toBe(50);
  });
});

describe("download pins", () => {
  const data = Buffer.from("hello");
  it("checks a SHA-256 pin or an npm integrity pin; an unpinned download is refused", () => {
    expect(pinMismatch({ url: "u", file: "f", sha256: sha256Hex(data) }, data)).toBeNull();
    expect(pinMismatch({ url: "u", file: "f", sha256: "0".repeat(64) }, data)).toMatch(/^SHA-256 /);
    expect(pinMismatch({ url: "u", file: "f", integrity: npmIntegrity(data) }, data)).toBeNull();
    expect(pinMismatch({ url: "u", file: "f", integrity: "sha512-x" }, data)).toMatch(/^integrity /);
    expect(pinMismatch({ url: "u", file: "f" }, data)).toBe("no pin");
  });
  it("reads a SHASUMS256.txt line by exact name", () => {
    const shasums = `${"a".repeat(64)}  node-v22.24.0-linux-x64.tar.xz\n${"b".repeat(64)}  win-x64/node.exe\n`;
    expect(shasumFor(shasums, "win-x64/node.exe")).toBe("b".repeat(64));
    expect(shasumFor(shasums, "node.exe")).toBeNull();
  });
  it("one Node version for both targets; the Java runtime holds java.base only", () => {
    expect(NODE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(JRE_MODULES).toEqual(["java.base"]);
  });
});

/** A minimal PE32+ file: MZ header, PE signature, optional header with 16 data directories. */
function fakePe(certificate?: Buffer): Buffer {
  const pe = 0x80;
  const optional = pe + 24;
  const body = Buffer.alloc(optional + 240 + 64);
  body.write("MZ", 0, "ascii");
  body.writeUInt32LE(pe, 0x3c);
  body.write("PE\0\0", pe, "binary");
  body.writeUInt16LE(0x20b, optional);
  if (!certificate) return body;
  const fieldOffset = optional + 112 + 4 * 8;
  body.writeUInt32LE(body.length, fieldOffset);
  body.writeUInt32LE(certificate.length, fieldOffset + 4);
  return Buffer.concat([body, certificate]);
}

describe("stripAuthenticode", () => {
  it("removes a trailing certificate table and zeroes its directory entry", () => {
    const signed = fakePe(Buffer.alloc(32, 7));
    const dir = readSecurityDirectory(signed);
    expect(dir.size).toBe(32);
    const stripped = stripAuthenticode(signed);
    expect(stripped.length).toBe(signed.length - 32);
    expect(readSecurityDirectory(stripped)).toMatchObject({ offset: 0, size: 0 });
  });
  it("leaves an unsigned file unchanged and refuses what is not a PE file", () => {
    const unsigned = fakePe();
    expect(stripAuthenticode(unsigned)).toBe(unsigned);
    expect(() => readSecurityDirectory(Buffer.alloc(100))).toThrow(/no MZ header/);
  });
  it("refuses a certificate table that is not the file's tail", () => {
    const signed = Buffer.concat([fakePe(Buffer.alloc(16)), Buffer.alloc(8)]);
    expect(() => stripAuthenticode(signed)).toThrow(/not at the end/);
  });
});

describe("JaVaFo (licence: free of charge, mention rrweb.org/javafo; spelled JaVaFo)", () => {
  it("the THIRD-PARTY note credits it in exactly those words", () => {
    const text = thirdPartyText("1.0.0");
    expect(text).toContain("JaVaFo — rrweb.org/javafo");
    // every mention spelled JaVaFo (javafo / JAVAFO only in file names and URLs)
    expect(text.match(/\bjavafo\b/gi)?.filter((w) => w !== "JaVaFo" && w !== "javafo")).toEqual([]);
    expect(text).not.toMatch(/Javafo|JaVafo|JavaFo/);
  });

  it("install-javafo downloads the official current jar, pinned to the same hash as the binary's jar", () => {
    expect(JAVAFO_URL).toBe("https://www.rrweb.org/javafo/current/javafo.jar");
    expect(JAVAFO_PAGE).toBe("https://www.rrweb.org/javafo/JaVaFo.htm");
    expect(JAVAFO_SHA256).toBe(JAVAFO_JAR_SHA256);
  });
});

describe("the offline standalone's clean-up (finding 31)", () => {
  it("removes the built binaries along with admin.yml and the development data directory", async () => {
    const { NEVER_SHIPPED } = await import("../../build-offline.mjs");
    expect(NEVER_SHIPPED).toEqual(expect.arrayContaining(["admin.yml", "offline-data", "dist-offline"]));
  });
});

describe("the binary's build ignores the e2e runner's build variables", () => {
  it("drops NEXT_DIST_DIR and OPENPAIRING_TEST_AIDS_BUILD, sets the offline build and its id", async () => {
    const { offlineBuildEnv, DIST_DIR } = await import("../../build-offline.mjs");
    const env = offlineBuildEnv(
      { PATH: "/bin", NEXT_DIST_DIR: ".next-e2e-offline", OPENPAIRING_TEST_AIDS_BUILD: "1" },
      "0.1.0-abc1234",
    );
    expect(env).toEqual({ PATH: "/bin", OPENPAIRING_BUILD: "offline", OPENPAIRING_BUILD_ID: "0.1.0-abc1234" });
    // ... so the build lands where the script looks for it.
    const { buildDistDir } = await import("../../../src/lib/build-dist-dir");
    expect(buildDistDir(env)).toBe(DIST_DIR);
  });
});

describe("signatureState (the manifest's signed flag stays honest)", () => {
  it("no signing command → unsigned", () => {
    expect(signatureState(false, { OPENPAIRING_SIGN_TRUSTED: "1" })).toEqual({ signed: false, signature: "none" });
  });
  it("signed with a self-signed (or any untrusted) certificate → signed: false, the SmartScreen hint stays", () => {
    expect(signatureState(true, {})).toEqual({ signed: false, signature: "self-signed" });
    expect(signatureState(true, { OPENPAIRING_SIGN_TRUSTED: "yes" })).toEqual({ signed: false, signature: "self-signed" });
  });
  it("signed with a certificate from a public CA (OPENPAIRING_SIGN_TRUSTED=1) → signed: true", () => {
    expect(signatureState(true, { OPENPAIRING_SIGN_TRUSTED: "1" })).toEqual({ signed: true, signature: "trusted" });
  });
});

describe("shippedCertificate", () => {
  const dir = () => mkdtempSync(path.join(os.tmpdir(), "op-cert-"));
  const PEM = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";
  it("none beside the files → nothing to ship", () => {
    expect(shippedCertificate(dir())).toBeUndefined();
  });
  it("records the public certificate (name, size, SHA-256)", () => {
    const d = dir();
    writeFileSync(path.join(d, CERTIFICATE_FILE), PEM);
    expect(shippedCertificate(d)).toEqual({ name: "openpairing-codesign.crt", size: PEM.length, sha256: sha256Hex(Buffer.from(PEM)) });
  });
  it("refuses one holding a private key, and one that is no certificate", () => {
    const d = dir();
    writeFileSync(path.join(d, CERTIFICATE_FILE), `${PEM}-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n`);
    expect(() => shippedCertificate(d)).toThrow(/private key/);
    writeFileSync(path.join(d, CERTIFICATE_FILE), "hello");
    expect(() => shippedCertificate(d)).toThrow(/not a PEM certificate/);
  });
});
