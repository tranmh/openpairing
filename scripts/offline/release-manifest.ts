/**
 * The release of the offline binaries that `scripts/deploy.sh` ships
 * (docs/plans/offline-single-binary.md, Phase 2b): from the build's
 * `dist-offline/manifest.json` to the public `manifest.json` the `/download`
 * page reads, plus `SHA256SUMS` (`sha256sum -c` format), in one directory
 * beside hard links of the two files — exactly what goes to the server.
 * A signed build adds the Linux file's detached signature `<name>.sig` and
 * the public certificate `openpairing-codesign.crt`: named in the manifest
 * (`signatureFile`, `certificate`), listed in SHA256SUMS (so the server's
 * check covers them), placed beside the binaries. A build without them gives
 * the release as before.
 *
 *   npx tsx scripts/offline/release-manifest.ts <dist-offline> <out dir> [--allow-dirty]
 *
 * Refuses (exit 1, the reason on stderr): a version with "-dirty" (a release
 * must come from a commit — the same one as the image), a missing target, a
 * file whose size or SHA-256 differs from the build manifest (re-hashed
 * here), anything the public schema rejects.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, linkSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DOWNLOAD_MANIFEST_SCHEMA,
  DOWNLOAD_TARGETS,
  downloadManifestSchema,
  type DownloadManifest,
} from "../../src/lib/offline/downloads/manifest";

export const CHECKSUMS_FILE = "SHA256SUMS";

/** A file of the release beside the binaries (detached signature, certificate), as the build recorded it. */
export interface BuildExtraFile {
  name: string;
  size: number;
  sha256: string;
}

/** The fields of `dist-offline/manifest.json` this script reads. */
export interface BuildManifest {
  version: string;
  commit: string;
  builtAt: string;
  files: {
    name: string;
    target: string;
    size: number;
    sha256: string;
    signed?: boolean;
    signature?: "none" | "self-signed" | "trusted";
    detachedSignature?: BuildExtraFile;
  }[];
  certificate?: BuildExtraFile;
}

export type ReleasePlan =
  | { ok: true; manifest: DownloadManifest; checksums: string; extras: BuildExtraFile[] }
  | { ok: false; problems: string[] };

const SHA256_RE = /^[0-9a-f]{64}$/;

/** Pure: the public manifest and the checksum list, or why there is no release. */
export function planRelease(build: BuildManifest, options: { allowDirty?: boolean } = {}): ReleasePlan {
  const problems: string[] = [];
  if (!options.allowDirty && /-dirty$/.test(build.version)) {
    problems.push(`version ${build.version} was built from a working tree with changes: commit first (a release comes from one commit)`);
  }
  for (const target of DOWNLOAD_TARGETS) {
    if (!build.files.some((f) => f.target === target)) problems.push(`no ${target} file in the build`);
  }
  const chosen = DOWNLOAD_TARGETS.flatMap((target) => build.files.filter((f) => f.target === target).map((f) => ({ ...f, target })));
  const extras: BuildExtraFile[] = [];
  const extra = (what: string, x: BuildExtraFile) => {
    if (!SHA256_RE.test(x.sha256) || !Number.isInteger(x.size) || x.size <= 0) problems.push(`${what} ${x.name}: no size / SHA-256 in the build manifest`);
    extras.push(x);
  };
  for (const f of chosen) {
    if (!f.detachedSignature) continue;
    if (f.detachedSignature.name !== `${f.name}.sig`) problems.push(`${f.name}: detached signature named ${f.detachedSignature.name}, expected ${f.name}.sig`);
    extra("signature", f.detachedSignature);
  }
  if (build.certificate) extra("certificate", build.certificate);
  if (extras.some((x) => x.name === CHECKSUMS_FILE || x.name === "manifest.json")) problems.push("a signature file would overwrite manifest.json / SHA256SUMS");
  const files = chosen.map((f) => ({
    target: f.target,
    name: f.name,
    size: f.size,
    sha256: f.sha256,
    signed: f.signed === true,
    ...(f.signature ? { signature: f.signature } : {}),
    ...(f.detachedSignature ? { signatureFile: f.detachedSignature.name } : {}),
  }));
  const candidate = {
    schema: DOWNLOAD_MANIFEST_SCHEMA,
    version: build.version,
    commit: build.commit,
    builtAt: build.builtAt,
    files,
    checksums: CHECKSUMS_FILE,
    ...(build.certificate ? { certificate: build.certificate.name } : {}),
  };
  const parsed = downloadManifestSchema.safeParse(candidate);
  if (!parsed.success) problems.push(...parsed.error.issues.map((i) => `manifest ${i.path.join(".") || "(root)"}: ${i.message}`));
  if (problems.length > 0 || !parsed.success) return { ok: false, problems };
  // The binaries first (as before signing), then what was added beside them.
  const checksums = [...parsed.data.files, ...extras].map((f) => `${f.sha256}  ${f.name}\n`).join("");
  return { ok: true, manifest: parsed.data, checksums, extras };
}

async function sha256File(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Hard link (no 300 MB copy) when on one file system, else a copy. */
function placeFile(from: string, to: string): void {
  try {
    linkSync(from, to);
  } catch {
    copyFileSync(from, to);
  }
}

export async function writeRelease(distDir: string, outDir: string, options: { allowDirty?: boolean } = {}): Promise<string[]> {
  const buildFile = path.join(distDir, "manifest.json");
  if (!existsSync(buildFile)) return [`no ${buildFile}: build first (node scripts/build-offline.mjs)`];
  const build = JSON.parse(readFileSync(buildFile, "utf8")) as BuildManifest;
  const plan = planRelease(build, options);
  if (!plan.ok) return plan.problems;
  const problems: string[] = [];
  for (const f of [...plan.manifest.files, ...plan.extras]) {
    const file = path.join(distDir, f.name);
    if (!existsSync(file)) {
      problems.push(`${f.name} missing in ${distDir}`);
      continue;
    }
    const size = statSync(file).size;
    if (size !== f.size) problems.push(`${f.name}: ${size} bytes, the build manifest says ${f.size}`);
    else if ((await sha256File(file)) !== f.sha256) problems.push(`${f.name}: SHA-256 differs from the build manifest`);
  }
  const certificate = plan.manifest.certificate;
  if (problems.length === 0 && certificate && /PRIVATE KEY/.test(readFileSync(path.join(distDir, certificate), "utf8"))) {
    problems.push(`${certificate} contains a private key — refusing to ship it`);
  }
  if (problems.length > 0) return problems;
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const f of [...plan.manifest.files, ...plan.extras]) placeFile(path.join(distDir, f.name), path.join(outDir, f.name));
  writeFileSync(path.join(outDir, CHECKSUMS_FILE), plan.checksums);
  writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(plan.manifest, null, 2) + "\n");
  return [];
}

async function cli(): Promise<number> {
  const args = process.argv.slice(2);
  const allowDirty = args.includes("--allow-dirty");
  const [distDir, outDir] = args.filter((a) => !a.startsWith("--"));
  if (!distDir || !outDir) {
    console.error("usage: tsx scripts/offline/release-manifest.ts <dist-offline> <out dir> [--allow-dirty]");
    return 2;
  }
  const problems = await writeRelease(path.resolve(distDir), path.resolve(outDir), { allowDirty });
  if (problems.length > 0) {
    console.error("[release-manifest] no release:");
    for (const p of problems) console.error(`  - ${p}`);
    return 1;
  }
  const manifest = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8")) as DownloadManifest;
  console.log(`[release-manifest] ${manifest.version} (${manifest.commit.slice(0, 12)}) → ${outDir}`);
  for (const f of manifest.files) {
    console.log(`  ${f.name}  ${f.size} bytes  sha256 ${f.sha256}  signature ${f.signature ?? (f.signed ? "signed" : "none")}${f.signatureFile ? ` (+ ${f.signatureFile})` : ""}`);
  }
  if (manifest.certificate) console.log(`  ${manifest.certificate}  (public certificate)`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli().then((code) => (process.exitCode = code));
}
