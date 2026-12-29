#!/usr/bin/env node

import { existsSync, mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const VERSION = "2.2";
/**
 * JaVaFo's official download, linked from its Advanced User Manual
 * (https://www.rrweb.org/javafo/aum/JaVaFo2_AUM.htm, itself linked from
 * https://www.rrweb.org/javafo/JaVaFo.htm). The former
 * `https://www.rrweb.org/javafo/javafo.jar` answers 404 (2026-12-16).
 */
export const JAVAFO_PAGE = "https://www.rrweb.org/javafo/JaVaFo.htm";
export const DOWNLOAD_URL = "https://www.rrweb.org/javafo/current/javafo.jar";
/**
 * SHA-256 of Rel. 2.2 (Build 3222) as served there on 2026-12-16 — the same
 * file as the project's bin/javafo.jar and the offline binary's pin
 * (`JAVAFO_JAR_SHA256`, scripts/offline/pins.ts; held equal by a test). A
 * download that does not match is refused: a new release is a deliberate pin
 * update, not a silent engine change.
 */
export const JAVAFO_SHA256 = "6d1eef8f83d433a5d6386a0a3bba8326d8d6ab654991e2be00e0c53ba49b247c";
const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const BIN_DIR = join(ROOT, "bin");
const JAR_PATH = join(BIN_DIR, "javafo.jar");

async function checkJava() {
  try {
    execSync("java -version", { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (existsSync(JAR_PATH)) {
    console.log(`JaVaFo already installed at ${JAR_PATH}`);
    return;
  }

  if (!await checkJava()) {
    console.warn(
      "Warning: Java not found on PATH. JaVaFo requires Java 8+ to run.\n" +
      "Install a JRE/JDK and ensure `java` is available on your PATH."
    );
  }

  if (!existsSync(BIN_DIR)) {
    mkdirSync(BIN_DIR, { recursive: true });
  }

  console.log(`Downloading JaVaFo ${VERSION}...`);

  const response = await fetch(DOWNLOAD_URL, { redirect: "follow" });
  if (!response.ok) {
    console.error(`Download of ${DOWNLOAD_URL} failed: ${response.status} ${response.statusText}`);
    console.error(`JaVaFo's page is ${JAVAFO_PAGE}: find the current javafo.jar there and place it in the bin/ directory.`);
    process.exit(1);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(buffer).digest("hex");
  if (actual !== JAVAFO_SHA256) {
    console.error(`${DOWNLOAD_URL}: SHA-256 ${actual}, pinned ${JAVAFO_SHA256} (JaVaFo ${VERSION}).`);
    console.error(`A new JaVaFo release? See ${JAVAFO_PAGE}; update the pin here and in scripts/offline/pins.ts deliberately.`);
    process.exit(1);
  }
  await writeFile(JAR_PATH, buffer);

  if (!existsSync(JAR_PATH)) {
    console.error(`Expected JAR not found at ${JAR_PATH}`);
    process.exit(1);
  }

  console.log(`JaVaFo ${VERSION} installed to ${JAR_PATH}`);
}

// Run as a script only (a test imports the pins above).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
