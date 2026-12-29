/**
 * Finding 84: the Windows executable's own version resource (scripts/offline/pe.ts).
 * The real-file case runs on the official node.exe of the build cache (left by
 * `./e2e/run.sh --driver binary --target win-x64` or `npm run build:offline`),
 * through the whole order of the build: signature removed → version resource →
 * postject's blob → still readable, still named OpenPairing.
 */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { numericVersion, openPairingVersionResource, readSecurityDirectory, readVersionStrings, setVersionResource, stripAuthenticode } from "../pe";
import { NODE_VERSION } from "../pins";

const NODE_EXE = path.join(process.cwd(), "node_modules/.cache/openpairing-offline-build/downloads", `node-v${NODE_VERSION}-win-x64.exe`);

describe("numericVersion", () => {
  it.each([
    ["0.1.0", [0, 1, 0, 0]],
    ["0.1.0-522aed1-dirty", [0, 1, 0, 0]],
    ["2.3", [2, 3, 0, 0]],
    ["1.2.3.4.5", [1, 2, 3, 4]],
    ["70000.1.0", [65535, 1, 0, 0]],
    ["dev", [0, 0, 0, 0]],
  ])("%s → %j", (v, expected) => {
    expect(numericVersion(v)).toEqual(expected);
  });
});

describe("the OpenPairing strings", () => {
  it("name OpenPairing everywhere Windows shows a name, and the file", () => {
    const r = openPairingVersionResource("0.1.0", "openpairing-0.1.0-win-x64.exe");
    expect(r).toMatchObject({ productName: "OpenPairing", fileDescription: "OpenPairing", companyName: "OpenPairing", originalFilename: "openpairing-0.1.0-win-x64.exe" });
    expect(JSON.stringify(r)).not.toMatch(/node/i);
  });
});

describe.skipIf(!existsSync(NODE_EXE))("on the official node.exe (build cache)", () => {
  it("replaces the strings and versions, and they survive postject's injection", async () => {
    const original = readFileSync(NODE_EXE);
    expect((await readVersionStrings(original)).FileDescription).toBe("Node.js JavaScript Runtime");
    // A signed file is refused (the signature would no longer match).
    await expect(setVersionResource(original, openPairingVersionResource("1.2.3", "x.exe"))).rejects.toThrow(/signature/);

    const edited = await setVersionResource(stripAuthenticode(original), openPairingVersionResource("1.2.3-abc", "openpairing-1.2.3-abc-win-x64.exe"));
    expect(readSecurityDirectory(edited).size).toBe(0);
    const v = await readVersionStrings(edited);
    expect(v).toMatchObject({ ProductName: "OpenPairing", FileDescription: "OpenPairing", CompanyName: "OpenPairing", FileVersion: "1.2.3-abc", ProductVersion: "1.2.3-abc", OriginalFilename: "openpairing-1.2.3-abc-win-x64.exe" });
    expect(JSON.stringify(v)).not.toContain("Node.js");

    const dir = mkdtempSync(path.join(os.tmpdir(), "op-version-"));
    const file = path.join(dir, "x.exe");
    writeFileSync(file, edited);
    const { inject } = createRequire(import.meta.url)("postject") as {
      inject(file: string, resource: string, data: Buffer, options: { sentinelFuse: string }): Promise<void>;
    };
    await inject(file, "NODE_SEA_BLOB", Buffer.from("blob"), { sentinelFuse: "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2" });
    const after = await readVersionStrings(readFileSync(file));
    expect(after.ProductName).toBe("OpenPairing");
    expect(after.FileDescription).toBe("OpenPairing");
  }, 120_000);
});
