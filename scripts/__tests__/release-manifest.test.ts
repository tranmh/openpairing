import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { planRelease, writeRelease, type BuildManifest } from "../offline/release-manifest";
import { parseDownloadManifest } from "../../src/lib/offline/downloads/manifest";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function build(overrides: Partial<BuildManifest> = {}): BuildManifest {
  return {
    version: "0.1.0-6c95af9",
    commit: "6c95af99aa11bb22cc33dd44ee55ff6677889900",
    builtAt: "2026-12-17T09:30:00.000Z",
    files: [
      { name: "openpairing-0.1.0-6c95af9-win-x64.exe", target: "win-x64", size: 3, sha256: sha("win"), signed: false },
      { name: "openpairing-0.1.0-6c95af9-linux-x64", target: "linux-x64", size: 5, sha256: sha("linux") },
    ],
    ...overrides,
  };
}

describe("planRelease", () => {
  it("writes the public manifest the page parses, and SHA256SUMS in sha256sum -c format", () => {
    const plan = planRelease(build());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(parseDownloadManifest(plan.manifest)).toEqual(plan.manifest);
    expect(plan.manifest.files.map((f) => [f.target, f.signed])).toEqual([["win-x64", false], ["linux-x64", false]]);
    expect(plan.manifest.checksums).toBe("SHA256SUMS");
    expect(plan.checksums).toBe(`${sha("win")}  openpairing-0.1.0-6c95af9-win-x64.exe\n${sha("linux")}  openpairing-0.1.0-6c95af9-linux-x64\n`);
  });

  it("refuses a -dirty build unless allowed (a release comes from one commit)", () => {
    const dirty = build({ version: "0.1.0-6c95af9-dirty" });
    const plan = planRelease(dirty);
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problems.join()).toMatch(/working tree with changes/);
    expect(planRelease(dirty, { allowDirty: true }).ok).toBe(true);
  });

  it("refuses a build without both targets", () => {
    const plan = planRelease(build({ files: [build().files[0]] }));
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problems).toContain("no linux-x64 file in the build");
  });

  it("a build without signatures gives the release as before: no signature fields, binaries only in SHA256SUMS", () => {
    const plan = planRelease(build());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.manifest.certificate).toBeUndefined();
    expect(plan.manifest.files.every((f) => f.signature === undefined && f.signatureFile === undefined)).toBe(true);
    expect(plan.extras).toEqual([]);
    expect(plan.checksums.trim().split("\n")).toHaveLength(2);
  });

  it("refuses a detached signature that is not <file>.sig", () => {
    const b = build();
    const plan = planRelease({ ...b, files: [b.files[0], { ...b.files[1], detachedSignature: { name: "other.sig", size: 1, sha256: sha("x") } }] });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problems.join()).toMatch(/expected openpairing-0\.1\.0-6c95af9-linux-x64\.sig/);
  });

  it("refuses what the public schema rejects (a bad checksum)", () => {
    const plan = planRelease(build({ files: [{ ...build().files[0], sha256: "x" }, build().files[1]] }));
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.problems.join()).toMatch(/sha256/);
  });
});

describe("writeRelease", () => {
  function dist(contents: Record<string, string> = { "openpairing-0.1.0-6c95af9-win-x64.exe": "win", "openpairing-0.1.0-6c95af9-linux-x64": "linux" }, manifest = build()) {
    const dir = mkdtempSync(path.join(tmpdir(), "release-dist-"));
    for (const [name, body] of Object.entries(contents)) writeFileSync(path.join(dir, name), body);
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
    return dir;
  }

  it("writes the two files, manifest.json and SHA256SUMS to the release directory", async () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), "release-out-")), "r");
    expect(await writeRelease(dist(), out)).toEqual([]);
    expect(readFileSync(path.join(out, "openpairing-0.1.0-6c95af9-linux-x64"), "utf8")).toBe("linux");
    expect(parseDownloadManifest(readFileSync(path.join(out, "manifest.json"), "utf8"))?.version).toBe("0.1.0-6c95af9");
    expect(readFileSync(path.join(out, "SHA256SUMS"), "utf8")).toContain(`${sha("win")}  openpairing-0.1.0-6c95af9-win-x64.exe`);
  });

  it("re-hashes: a file changed after the build is refused, nothing written", async () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), "release-out-")), "r");
    const problems = await writeRelease(dist({ "openpairing-0.1.0-6c95af9-win-x64.exe": "WIN", "openpairing-0.1.0-6c95af9-linux-x64": "linux" }), out);
    expect(problems).toEqual(["openpairing-0.1.0-6c95af9-win-x64.exe: SHA-256 differs from the build manifest"]);
    expect(existsSync(out)).toBe(false);
  });

  it("refuses a missing file and a wrong size", async () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), "release-out-")), "r");
    const problems = await writeRelease(dist({ "openpairing-0.1.0-6c95af9-win-x64.exe": "wi" }), out);
    expect(problems).toEqual([
      "openpairing-0.1.0-6c95af9-win-x64.exe: 2 bytes, the build manifest says 3",
      expect.stringMatching(/linux-x64 missing in/),
    ]);
  });

  const CRT = "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n";
  const LINUX = "openpairing-0.1.0-6c95af9-linux-x64";
  const WIN = "openpairing-0.1.0-6c95af9-win-x64.exe";
  function signedBuild(crt = CRT): BuildManifest {
    const b = build();
    return {
      ...b,
      files: [
        { ...b.files[0], signed: false, signature: "self-signed" },
        { ...b.files[1], signed: false, signature: "self-signed", detachedSignature: { name: `${LINUX}.sig`, size: 3, sha256: sha("sig") } },
      ],
      certificate: { name: "openpairing-codesign.crt", size: Buffer.byteLength(crt), sha256: sha(crt) },
    };
  }

  it("a signed build: ships the .sig and the certificate, names them in the manifest, lists them in SHA256SUMS", async () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), "release-out-")), "r");
    const d = dist({ [WIN]: "win", [LINUX]: "linux", [`${LINUX}.sig`]: "sig", "openpairing-codesign.crt": CRT }, signedBuild());
    expect(await writeRelease(d, out)).toEqual([]);
    expect(readFileSync(path.join(out, `${LINUX}.sig`), "utf8")).toBe("sig");
    expect(readFileSync(path.join(out, "openpairing-codesign.crt"), "utf8")).toBe(CRT);
    const m = parseDownloadManifest(readFileSync(path.join(out, "manifest.json"), "utf8"));
    expect(m?.certificate).toBe("openpairing-codesign.crt");
    expect(m?.files.map((f) => [f.target, f.signed, f.signature, f.signatureFile])).toEqual([
      ["win-x64", false, "self-signed", undefined],
      ["linux-x64", false, "self-signed", `${LINUX}.sig`],
    ]);
    expect(readFileSync(path.join(out, "SHA256SUMS"), "utf8")).toBe(
      `${sha("win")}  ${WIN}\n${sha("linux")}  ${LINUX}\n${sha("sig")}  ${LINUX}.sig\n${sha(CRT)}  openpairing-codesign.crt\n`,
    );
  });

  it("a signed build: a .sig or certificate changed or missing after the build is refused, and a certificate with a private key", async () => {
    const files = { [WIN]: "win", [LINUX]: "linux", [`${LINUX}.sig`]: "SIG", "openpairing-codesign.crt": CRT };
    const out = path.join(mkdtempSync(path.join(tmpdir(), "release-out-")), "r");
    expect(await writeRelease(dist(files, signedBuild()), out)).toEqual([`${LINUX}.sig: SHA-256 differs from the build manifest`]);
    const noCrt: Record<string, string> = { ...files, [`${LINUX}.sig`]: "sig" };
    delete noCrt["openpairing-codesign.crt"];
    expect((await writeRelease(dist(noCrt, signedBuild()), out))[0]).toMatch(/openpairing-codesign\.crt missing in/);
    const leaky = `${CRT}-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n`;
    expect(await writeRelease(dist({ ...files, [`${LINUX}.sig`]: "sig", "openpairing-codesign.crt": leaky }, signedBuild(leaky)), out)).toEqual([
      "openpairing-codesign.crt contains a private key — refusing to ship it",
    ]);
    expect(existsSync(out)).toBe(false);
  });

  it("explains a missing build", async () => {
    const empty = mkdtempSync(path.join(tmpdir(), "release-none-"));
    expect((await writeRelease(empty, path.join(empty, "out")))[0]).toMatch(/build first/);
  });
});
