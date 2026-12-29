/**
 * The code signing of the offline binaries (docs/plans/offline-single-binary.md,
 * "Code signing"): scripts/offline/sign-setup.sh (the key pair) and
 * scripts/offline/sign.sh (Authenticode for win-x64, a detached signature for
 * linux-x64, `--verify`). Real tools on a throwaway key pair in a temp
 * directory (OPENPAIRING_SIGN_DIR) — never the machine's own key pair.
 *
 * Skipped (not failed) without osslsigncode / openssl. The case on the real
 * single executable needs the official node.exe of the build cache (left by
 * `node scripts/build-offline.mjs`); it is skipped without it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { SEA_SENTINEL_FUSE } from "../package-binary";
import { openPairingVersionResource, readSecurityDirectory, readVersionStrings, setVersionResource, stripAuthenticode } from "../pe";
import { NODE_VERSION } from "../pins";
import { tinyPe } from "./tiny-pe.mjs";

const ROOT = path.resolve(__dirname, "../../..");
const SIGN = path.join(ROOT, "scripts/offline/sign.sh");
const SETUP = path.join(ROOT, "scripts/offline/sign-setup.sh");
const NODE_EXE = path.join(ROOT, "node_modules/.cache/openpairing-offline-build/downloads", `node-v${NODE_VERSION}-win-x64.exe`);

function which(tool: string): string | null {
  const r = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}
const OSSLSIGNCODE = which("osslsigncode");
const OPENSSL = which("openssl");
const HAVE_TOOLS = OSSLSIGNCODE !== null && OPENSSL !== null;

function run(cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const tmp = mkdtempSync(path.join(os.tmpdir(), "op-sign-"));
const KEYS = path.join(tmp, "keys");
const env = { OPENPAIRING_SIGN_DIR: KEYS };
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function flipByte(file: string, at: number) {
  const b = readFileSync(file);
  b[at] ^= 0xff;
  writeFileSync(file, b);
}

describe.skipIf(!HAVE_TOOLS)("sign-setup.sh", () => {
  beforeAll(() => {
    const r = run(SETUP, [], env);
    expect(r.status, r.out).toBe(0);
  }, 60_000);

  it("creates a self-signed RSA 3072 code-signing pair outside the repo, modes 700 / 600", () => {
    expect(statSync(KEYS).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(KEYS, "codesign.key")).mode & 0o777).toBe(0o600);
    const text = execFileSync("openssl", ["x509", "-in", path.join(KEYS, "codesign.crt"), "-noout", "-text"], { encoding: "utf8" });
    expect(text).toMatch(/Subject: CN\s*=\s*OpenPairing \(self-signed\), O\s*=\s*OpenPairing/);
    expect(text).toMatch(/Public-Key: \(3072 bit\)/);
    expect(text).toMatch(/Signature Algorithm: sha256WithRSAEncryption/);
    expect(text).toMatch(/Basic Constraints: critical\s+CA:FALSE/);
    expect(text).toMatch(/Key Usage: critical\s+Digital Signature/);
    expect(text).toMatch(/Extended Key Usage:\s+Code Signing/);
    expect(readFileSync(path.join(KEYS, "codesign.crt"), "utf8")).not.toMatch(/PRIVATE KEY/);
  });

  it("never overwrites: a second run keeps both files, a half pair is refused", () => {
    const key = readFileSync(path.join(KEYS, "codesign.key"));
    const crt = readFileSync(path.join(KEYS, "codesign.crt"));
    const again = run(SETUP, [], env);
    expect(again.status).toBe(0);
    expect(again.out).toMatch(/exists already \(left unchanged\)/);
    expect(readFileSync(path.join(KEYS, "codesign.key")).equals(key)).toBe(true);
    expect(readFileSync(path.join(KEYS, "codesign.crt")).equals(crt)).toBe(true);

    const half = path.join(tmp, "half");
    mkdirSync(half, { mode: 0o700 });
    writeFileSync(path.join(half, "codesign.key"), "keep me");
    const r = run(SETUP, [], { OPENPAIRING_SIGN_DIR: half });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/refusing to overwrite/);
    expect(readFileSync(path.join(half, "codesign.key"), "utf8")).toBe("keep me");
    expect(existsSync(path.join(half, "codesign.crt"))).toBe(false);
  });

  it("--check: 0 when ready (with the fingerprint), 1 for a missing pair — and creates nothing", () => {
    const ok = run(SETUP, ["--check"], env);
    expect(ok.status, ok.out).toBe(0);
    expect(ok.out).toMatch(/ok +the key matches the certificate/);
    expect(ok.out).toMatch(/ok +SHA-256 fingerprint ([0-9A-F]{2}:){31}[0-9A-F]{2}/);
    const none = path.join(tmp, "none");
    const missing = run(SETUP, ["--check"], { OPENPAIRING_SIGN_DIR: none });
    expect(missing.status).toBe(1);
    expect(missing.out).toMatch(/no signing directory/);
    expect(existsSync(none)).toBe(false);
  });

  it("--check: 1 for a key of another pair, a key readable by others, a certificate valid for less than 90 days", () => {
    const other = path.join(tmp, "other");
    expect(run(SETUP, [], { OPENPAIRING_SIGN_DIR: other }).status).toBe(0);
    const mixed = path.join(tmp, "mixed");
    mkdirSync(mixed, { mode: 0o700 });
    writeFileSync(path.join(mixed, "codesign.key"), readFileSync(path.join(other, "codesign.key")), { mode: 0o600 });
    writeFileSync(path.join(mixed, "codesign.crt"), readFileSync(path.join(KEYS, "codesign.crt")));
    const r = run(SETUP, ["--check"], { OPENPAIRING_SIGN_DIR: mixed });
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/does not belong to/);

    chmodSync(path.join(other, "codesign.key"), 0o644);
    const open = run(SETUP, ["--check"], { OPENPAIRING_SIGN_DIR: other });
    expect(open.status).toBe(1);
    expect(open.out).toMatch(/mode 644, expected 600/);
    chmodSync(path.join(other, "codesign.key"), 0o600);

    // Same key, a certificate for 30 days.
    const soon = path.join(tmp, "soon");
    mkdirSync(soon, { mode: 0o700 });
    writeFileSync(path.join(soon, "codesign.key"), readFileSync(path.join(other, "codesign.key")), { mode: 0o600 });
    execFileSync("openssl", [
      "req", "-x509", "-new", "-key", path.join(soon, "codesign.key"), "-sha256", "-days", "30",
      "-subj", "/CN=OpenPairing (self-signed)/O=OpenPairing", "-addext", "extendedKeyUsage=codeSigning",
      "-out", path.join(soon, "codesign.crt"),
    ]);
    const expiring = run(SETUP, ["--check"], { OPENPAIRING_SIGN_DIR: soon });
    expect(expiring.status).toBe(1);
    expect(expiring.out).toMatch(/within 90 days/);
  }, 60_000);

  it("refuses a signing directory inside the repository", () => {
    const inside = path.join(ROOT, "node_modules/.cache/op-sign-test-never-created");
    for (const args of [[], ["--check"]]) {
      const r = run(SETUP, args, { OPENPAIRING_SIGN_DIR: inside });
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/must live outside the repository/);
    }
    expect(existsSync(inside)).toBe(false);
  });
});

describe.skipIf(!HAVE_TOOLS)("sign.sh", () => {
  beforeAll(() => {
    if (!existsSync(path.join(KEYS, "codesign.key"))) expect(run(SETUP, [], env).status).toBe(0);
  }, 60_000);

  it("win-x64: an Authenticode signature (SHA-256, our certificate) that --verify accepts; a changed byte fails", () => {
    const dir = mkdtempSync(path.join(tmp, "win-"));
    const exe = path.join(dir, "app.exe");
    writeFileSync(exe, tinyPe(1));
    const before = readFileSync(exe);
    const r = run(SIGN, [exe, "win-x64"], env);
    expect(r.status, r.out).toBe(0);
    const signed = readFileSync(exe);
    expect(signed.equals(before)).toBe(false);
    // The certificate table is the file's tail, the bytes before it are the program.
    const sec = readSecurityDirectory(signed);
    expect(sec.size).toBeGreaterThan(0);
    expect(sec.offset + sec.size).toBe(signed.length);
    expect(stripAuthenticode(signed).subarray(0x200, 0x400).equals(before.subarray(0x200, 0x400))).toBe(true);

    const v = run("osslsigncode", ["verify", "-CAfile", path.join(KEYS, "codesign.crt"), "-in", exe]);
    expect(v.status, v.out).toBe(0);
    expect(v.out).toMatch(/Message digest algorithm\s*: SHA256/);
    expect(v.out).toMatch(/Subject: O=OpenPairing,CN=OpenPairing \(self-signed\)/);
    expect(v.out).toMatch(/Text description: OpenPairing/);
    expect(v.out).toMatch(/URL description: https:\/\/openpairing\.org/);
    expect(v.out).toMatch(/^Signature verification: ok/m);
    // Without our certificate as the anchor it is not trusted (self-signed).
    expect(run("osslsigncode", ["verify", "-in", exe]).status).not.toBe(0);

    expect(run(SIGN, ["--verify", exe, "win-x64"], env).status).toBe(0);
    const crt = readFileSync(path.join(dir, "openpairing-codesign.crt"), "utf8");
    expect(crt).toBe(readFileSync(path.join(KEYS, "codesign.crt"), "utf8"));
    expect(crt).not.toMatch(/PRIVATE KEY/);
    // No temporary file left beside it.
    expect(execFileSync("ls", ["-A", dir], { encoding: "utf8" }).trim().split("\n").sort()).toEqual(["app.exe", "openpairing-codesign.crt"]);

    flipByte(exe, 0x201);
    const bad = run(SIGN, ["--verify", exe, "win-x64"], env);
    expect(bad.status).toBe(1);
    expect(bad.out).toMatch(/^sign\.sh: Authenticode verification of .* failed/);
  }, 60_000);

  it("linux-x64: a detached <file>.sig the documented openssl command verifies; a changed byte fails", () => {
    const dir = mkdtempSync(path.join(tmp, "linux-"));
    const file = path.join(dir, "openpairing-linux-x64");
    writeFileSync(file, Buffer.from("an ELF file would be here\n".repeat(1000)));
    chmodSync(file, 0o755);
    const before = readFileSync(file);
    const r = run(SIGN, [file, "linux-x64"], env);
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(file).equals(before)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o755);
    expect(statSync(`${file}.sig`).size).toBe(384); // RSA 3072
    // What the download page tells a user to run, in the download folder.
    const user = spawnSync(
      "bash",
      ["-c", 'cd "$1" && openssl dgst -sha256 -verify <(openssl x509 -in openpairing-codesign.crt -pubkey -noout) -signature "$2.sig" "$2"', "_", dir, path.basename(file)],
      { encoding: "utf8" },
    );
    expect(user.stdout.trim()).toBe("Verified OK");
    expect(run(SIGN, ["--verify", file, "linux-x64"], env).status).toBe(0);

    flipByte(file, 10);
    const bad = run(SIGN, ["--verify", file, "linux-x64"], env);
    expect(bad.status).toBe(1);
    expect(bad.out).toMatch(/does not verify/);
  }, 60_000);

  it("--verify refuses a certificate beside the file that is not ours", () => {
    const dir = mkdtempSync(path.join(tmp, "foreign-"));
    const file = path.join(dir, "f");
    writeFileSync(file, "x");
    expect(run(SIGN, [file, "linux-x64"], env).status).toBe(0);
    writeFileSync(path.join(dir, "openpairing-codesign.crt"), readFileSync(path.join(tmp, "other", "codesign.crt")));
    const r = run(SIGN, ["--verify", file, "linux-x64"], env);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/differs from/);
  });

  it("refuses with a one-line reason: no key, unknown target, missing tool, a certificate holding a private key", () => {
    const dir = mkdtempSync(path.join(tmp, "refuse-"));
    const file = path.join(dir, "f");
    writeFileSync(file, "x");
    const noKey = run(SIGN, [file, "linux-x64"], { OPENPAIRING_SIGN_DIR: path.join(tmp, "nothing-here") });
    expect(noKey.status).toBe(1);
    expect(noKey.out.trim().split("\n")).toHaveLength(1);
    expect(noKey.out).toMatch(/no certificate .*sign-setup\.sh/);

    const target = run(SIGN, [file, "darwin-arm64"], env);
    expect(target.status).toBe(1);
    expect(target.out).toMatch(/unknown target 'darwin-arm64'/);

    // A PATH with openssl but without osslsigncode.
    const bin = path.join(tmp, "path-without-osslsigncode");
    mkdirSync(bin, { recursive: true });
    if (!existsSync(path.join(bin, "openssl"))) symlinkSync(OPENSSL as string, path.join(bin, "openssl"));
    const exe = path.join(dir, "a.exe");
    writeFileSync(exe, tinyPe());
    const tool = spawnSync("/bin/bash", [SIGN, exe, "win-x64"], { encoding: "utf8", env: { ...process.env, ...env, PATH: bin } });
    expect(tool.status).toBe(1);
    expect(tool.stderr).toMatch(/osslsigncode is not installed/);
    expect(readFileSync(exe).equals(tinyPe())).toBe(true);

    const leaky = path.join(tmp, "leaky");
    mkdirSync(leaky, { mode: 0o700 });
    writeFileSync(path.join(leaky, "codesign.key"), readFileSync(path.join(KEYS, "codesign.key")), { mode: 0o600 });
    writeFileSync(path.join(leaky, "codesign.crt"), readFileSync(path.join(KEYS, "codesign.crt"), "utf8") + readFileSync(path.join(KEYS, "codesign.key"), "utf8"));
    const leak = run(SIGN, [file, "linux-x64"], { OPENPAIRING_SIGN_DIR: leaky });
    expect(leak.status).toBe(1);
    expect(leak.out).toMatch(/contains a private key/);
    expect(existsSync(`${file}.sig`)).toBe(false);
    expect(existsSync(path.join(dir, "openpairing-codesign.crt"))).toBe(false);
  });

  it("a failed sign leaves the file as it was (no partial result)", () => {
    const dir = mkdtempSync(path.join(tmp, "notpe-"));
    const exe = path.join(dir, "not-a-pe.exe");
    writeFileSync(exe, "MZ but nothing else");
    const r = run(SIGN, [exe, "win-x64"], env);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/^sign\.sh: osslsigncode sign failed/);
    expect(readFileSync(exe, "utf8")).toBe("MZ but nothing else");
    expect(execFileSync("ls", ["-A", dir], { encoding: "utf8" }).trim()).toBe("not-a-pe.exe");
  });
});

/**
 * The real Windows single executable: node.exe without its signature → our
 * version resource → postject's blob → sign.sh. The Authenticode signature is
 * appended as the certificate table; the blob Node finds at start (the
 * NODE_SEA_BLOB resource, the fuse) and the version resource must be intact.
 * (Not a start on Windows — that is the VM smoke's job.)
 */
describe.skipIf(!HAVE_TOOLS || !existsSync(NODE_EXE))("sign.sh on the real single executable (build cache)", () => {
  it("keeps the SEA blob, the fuse and the version resource; the signature is the file's tail", async () => {
    if (!existsSync(path.join(KEYS, "codesign.key"))) expect(run(SETUP, [], env).status).toBe(0);
    const dir = mkdtempSync(path.join(tmp, "sea-"));
    const exe = path.join(dir, "openpairing-1.2.3-abc-win-x64.exe");
    writeFileSync(exe, await setVersionResource(stripAuthenticode(readFileSync(NODE_EXE)), openPairingVersionResource("1.2.3-abc", path.basename(exe))));
    const blob = Buffer.concat([Buffer.from("sea blob for the signing test "), Buffer.alloc(4096, 7)]);
    const { inject } = createRequire(import.meta.url)("postject") as {
      inject(file: string, resource: string, data: Buffer, options: { sentinelFuse: string }): Promise<void>;
    };
    await inject(exe, "NODE_SEA_BLOB", blob, { sentinelFuse: SEA_SENTINEL_FUSE });
    const unsigned = readFileSync(exe);

    const r = run(SIGN, [exe, "win-x64"], env);
    expect(r.status, r.out).toBe(0);
    const signed = readFileSync(exe);
    const sec = readSecurityDirectory(signed);
    expect(sec.size).toBeGreaterThan(0);
    expect(sec.offset + sec.size).toBe(signed.length);
    // Everything before the certificate table is the unsigned program (Authenticode
    // pads to 8 bytes and writes the directory entry and the PE checksum only).
    expect(sec.offset - unsigned.length).toBeLessThan(8);
    expect(signed.indexOf(`${SEA_SENTINEL_FUSE}:1`)).toBeGreaterThan(0);
    expect(signed.indexOf(blob)).toBeGreaterThan(0);
    expect(signed.indexOf(blob)).toBe(unsigned.indexOf(blob));
    const v = await readVersionStrings(signed);
    expect(v).toMatchObject({ ProductName: "OpenPairing", FileDescription: "OpenPairing", FileVersion: "1.2.3-abc" });
    const ResEdit = await import("resedit");
    const res = ResEdit.NtExecutableResource.from(ResEdit.NtExecutable.from(signed, { ignoreCert: true }));
    const entry = res.entries.find((e) => e.id === "NODE_SEA_BLOB" || (typeof e.id === "object" && String((e.id as { value?: string }).value) === "NODE_SEA_BLOB"));
    expect(entry, "the NODE_SEA_BLOB resource").toBeDefined();
    expect(Buffer.from(entry!.bin).equals(blob)).toBe(true);
    expect(run(SIGN, ["--verify", exe, "win-x64"], env).status).toBe(0);
    unlinkSync(exe);
  }, 180_000);
});
