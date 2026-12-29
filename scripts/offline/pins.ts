/**
 * Every third-party file the offline binary is built from, pinned by version
 * and checksum (docs/plans/offline-single-binary.md, Phase 2). A download
 * that does not match its pin fails the build. Update a pin only together
 * with its version, from the producer's published checksum where there is
 * one (nodejs.org SHASUMS256.txt, the Adoptium API, the npm registry's
 * integrity); bbpPairings and JaVaFo publish none: their hashes are those of
 * the files the project already uses (bin/ of the development checkout,
 * docs/plans/offline-single-binary.md "Phase 2 result").
 */

export type Target = "linux-x64" | "win-x64";
export const TARGETS: readonly Target[] = ["linux-x64", "win-x64"];

export interface Download {
  url: string;
  /** File name in the download cache. */
  file: string;
  /** Hex SHA-256 of the file (or `sha512-…` base64 integrity of an npm tarball). */
  sha256?: string;
  integrity?: string;
}

/** Node.js: the same version for both targets, its official builds (one runtime for both the SEA and the blob). */
export const NODE_VERSION = "22.24.0";
export const NODE: Record<Target, Download> = {
  "linux-x64": {
    url: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz`,
    file: `node-v${NODE_VERSION}-linux-x64.tar.xz`,
    sha256: "d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2",
  },
  "win-x64": {
    url: `https://nodejs.org/dist/v${NODE_VERSION}/win-x64/node.exe`,
    file: `node-v${NODE_VERSION}-win-x64.exe`,
    sha256: "f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825",
  },
};
/** Checked against the pins above at download time (the producer's list). */
export const NODE_SHASUMS_URL = `https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt`;
export const NODE_SHASUMS_NAMES: Record<Target, string> = {
  "linux-x64": `node-v${NODE_VERSION}-linux-x64.tar.xz`,
  "win-x64": "win-x64/node.exe",
};

/**
 * Eclipse Temurin JDK, the same release for both targets: the Linux JDK's
 * `jlink` builds both runtimes (the Windows one from the Windows JDK's
 * `jmods`; jlink refuses jmods of another version), its `javac` compiles
 * JaVaFoDaemon. Major version 21 as in the Docker image.
 */
export const TEMURIN_RELEASE = "jdk-21.0.13.1+2";
export const TEMURIN_JAVA_VERSION = "21.0.13.1";
export const TEMURIN: Record<Target, Download> = {
  "linux-x64": {
    url: "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz",
    file: "OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz",
    sha256: "bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e",
  },
  "win-x64": {
    url: "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip",
    file: "OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip",
    sha256: "bbebea1469996b276683c9299c227b294f85c847039c82633218186a4ad4fbf2",
  },
};
/** The modules JaVaFo needs (`jdeps` on javafo.jar and JaVaFoDaemon: java.base only). */
export const JRE_MODULES = ["java.base"];

/** The `sharp` native package per target, the version `sharp` itself pins (node_modules/sharp optionalDependencies). */
export const SHARP_VERSION = "0.35.5";
export const SHARP_NATIVE_WIN: Download = {
  url: `https://registry.npmjs.org/@img/sharp-win32-x64/-/sharp-win32-x64-${SHARP_VERSION}.tgz`,
  file: `sharp-win32-x64-${SHARP_VERSION}.tgz`,
  integrity: "sha512-x76eH0vEiHlcMQu8Y8IenntaACtddpT6W0wmXtWrnKcnKI7ME5DdgqhAD6SEWOEl1v2zDvkZDhFA9KnURwpfqg==",
};
/** The Linux native packages come from the standalone build's own node_modules. */
export const SHARP_NATIVE_LINUX_PACKAGES = ["@img/sharp-linux-x64", "@img/sharp-libvips-linux-x64"];

/** JaVaFo Rel. 2.2 (Build 3222): the build uses the project's bin/javafo.jar, checked by its hash — the same file as https://www.rrweb.org/javafo/current/javafo.jar (2026-12-16; `scripts/install-javafo.mjs` pins the same hash, held equal by a test). */
export const JAVAFO_JAR_SHA256 = "6d1eef8f83d433a5d6386a0a3bba8326d8d6ab654991e2be00e0c53ba49b247c";
