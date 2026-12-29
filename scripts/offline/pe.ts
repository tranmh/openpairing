/**
 * Removing the Authenticode signature of a Windows executable (the official
 * `node.exe`) before the single-executable blob is injected — what
 * `signtool remove /s` does, in a few lines so the Windows binary can be
 * built on Linux. Injection changes the file, so the old signature would no
 * longer match: an invalidly signed file looks worse to Windows than an
 * unsigned one. A real signature is added after the injection, by the
 * signing step (`OPENPAIRING_SIGN_COMMAND`, see package-binary.ts).
 */

/** PE32+ optional-header magic. */
const PE32_PLUS = 0x20b;
const PE32 = 0x10b;
/** IMAGE_DIRECTORY_ENTRY_SECURITY */
const SECURITY_DIRECTORY = 4;

export interface SecurityDirectory {
  /** File offset of the field pair (VirtualAddress, Size) in the optional header. */
  fieldOffset: number;
  /** File offset of the certificate table (for this directory it is a file offset, not an RVA). */
  offset: number;
  size: number;
}

export function readSecurityDirectory(exe: Buffer): SecurityDirectory {
  if (exe.length < 0x40 || exe.toString("ascii", 0, 2) !== "MZ") throw new Error("not a PE file (no MZ header)");
  const pe = exe.readUInt32LE(0x3c);
  if (exe.toString("binary", pe, pe + 4) !== "PE\0\0") throw new Error("not a PE file (no PE signature)");
  const optional = pe + 4 + 20;
  const magic = exe.readUInt16LE(optional);
  const directories = magic === PE32_PLUS ? optional + 112 : magic === PE32 ? optional + 96 : -1;
  if (directories < 0) throw new Error(`unknown optional-header magic 0x${magic.toString(16)}`);
  const fieldOffset = directories + SECURITY_DIRECTORY * 8;
  return { fieldOffset, offset: exe.readUInt32LE(fieldOffset), size: exe.readUInt32LE(fieldOffset + 4) };
}

/** The executable without its signature (unchanged when unsigned). The certificate table must be the file's tail. */
export function stripAuthenticode(exe: Buffer): Buffer {
  const dir = readSecurityDirectory(exe);
  if (dir.size === 0) return exe;
  if (dir.offset + dir.size !== exe.length) {
    throw new Error(`the certificate table (${dir.offset}+${dir.size}) is not at the end of the file (${exe.length})`);
  }
  const out = Buffer.from(exe.subarray(0, dir.offset));
  out.writeUInt32LE(0, dir.fieldOffset);
  out.writeUInt32LE(0, dir.fieldOffset + 4);
  return out;
}

/**
 * Finding 84: the Windows executable's own version resource. The single
 * executable is a copy of `node.exe`, whose version resource names it "Node.js
 * JavaScript Runtime" / publisher "Node.js" — what the Windows firewall
 * question, the rules Windows adds, the Task Manager and the file properties
 * show. The strings and numbers are replaced before the blob is injected
 * (resources first, then postject's `NODE_SEA_BLOB`, then the signing step),
 * with `resedit` (pure JavaScript: the Windows file is built on Linux).
 */
export interface VersionResource {
  /** The app version (`0.1.0`, `0.1.0-522aed1-dirty`): the string as given, the numbers from its leading digits. */
  version: string;
  productName: string;
  fileDescription: string;
  companyName: string;
  legalCopyright: string;
  originalFilename: string;
  internalName: string;
}

/** `0.1.0-522aed1-dirty` → [0, 1, 0, 0]; each part 0..65535. */
export function numericVersion(version: string): [number, number, number, number] {
  const parts = (/^\d+(?:\.\d+){0,3}/.exec(version.trim())?.[0] ?? "0").split(".").map((n) => Math.min(65535, Number(n)));
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4) as [number, number, number, number];
}

/** The resource strings of the OpenPairing executable. */
export function openPairingVersionResource(version: string, fileName: string): VersionResource {
  return {
    version,
    productName: "OpenPairing",
    fileDescription: "OpenPairing",
    companyName: "OpenPairing",
    legalCopyright: "OpenPairing — AGPL-3.0-only",
    originalFilename: fileName,
    internalName: "openpairing",
  };
}

/** The executable with its version resource replaced (every language the resource carries). Unsigned input only. */
export async function setVersionResource(exe: Buffer, info: VersionResource): Promise<Buffer> {
  if (readSecurityDirectory(exe).size !== 0) throw new Error("setVersionResource: remove the signature first (a changed file no longer matches it)");
  const ResEdit = await import("resedit");
  const nt = ResEdit.NtExecutable.from(exe);
  const res = ResEdit.NtExecutableResource.from(nt);
  const infos = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (infos.length === 0) throw new Error("setVersionResource: the executable has no version resource");
  const [a, b, c, d] = numericVersion(info.version);
  for (const vi of infos) {
    // The numbers first: resedit's setters also rewrite the version strings, set below.
    vi.setFileVersion(a, b, c, d);
    vi.setProductVersion(a, b, c, d);
    const langs = vi.getAllLanguagesForStringValues();
    for (const lang of langs.length > 0 ? langs : [{ lang: vi.lang as number, codepage: 1200 }]) {
      vi.setStringValues(lang, {
        ProductName: info.productName,
        FileDescription: info.fileDescription,
        CompanyName: info.companyName,
        LegalCopyright: info.legalCopyright,
        OriginalFilename: info.originalFilename,
        InternalName: info.internalName,
        FileVersion: info.version,
        ProductVersion: info.version,
      });
    }
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(nt);
  return Buffer.from(nt.generate());
}

/** The version strings of an executable (for tests and the build log). */
export async function readVersionStrings(exe: Buffer): Promise<Record<string, string>> {
  const ResEdit = await import("resedit");
  const nt = ResEdit.NtExecutable.from(exe, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(nt);
  const [vi] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (!vi) return {};
  const [lang] = vi.getAllLanguagesForStringValues();
  return lang ? vi.getStringValues(lang) : {};
}
