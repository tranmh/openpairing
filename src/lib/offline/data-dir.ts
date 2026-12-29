/**
 * The data directory on disk (layout: `paths.ts`): created on start-up, and
 * the generated `AUTH_SECRET` kept in it, so sessions survive a restart
 * without the user ever seeing a secret. File system only — no database.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { OfflineDataLayout } from "./paths";

/** Creates the root and its sub-directories (idempotent). */
export function ensureDataLayout(layout: OfflineDataLayout): void {
  for (const dir of [layout.root, layout.db, layout.images, layout.backups, layout.logs]) {
    mkdirSync(dir, { recursive: true });
  }
}

/** A fresh secret: 32 random bytes, base64url (what `openssl rand -base64 32` gives, URL-safe). */
export function generateAuthSecret(): string {
  return randomBytes(32).toString("base64url");
}

export type AuthSecretSource = "environment" | "data-dir" | "generated";

/**
 * The session secret of this installation. An `AUTH_SECRET` (or the v4
 * `NEXTAUTH_SECRET`) already in the environment wins; else the one stored in
 * `<data dir>/auth-secret`; else a new one, written there with mode 0600
 * (exclusive create: two starts at once never write two different secrets).
 * The result is put into `env.AUTH_SECRET` for NextAuth and the proxy.
 */
export function ensureAuthSecret(
  layout: OfflineDataLayout,
  env: Record<string, string | undefined> = process.env,
): AuthSecretSource {
  if (env.AUTH_SECRET?.trim() || env.NEXTAUTH_SECRET?.trim()) return "environment";
  let source: AuthSecretSource = "data-dir";
  if (!existsSync(layout.authSecret)) {
    try {
      writeFileSync(layout.authSecret, `${generateAuthSecret()}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
      source = "generated";
    } catch (err) {
      // Another start created it in between: read that one.
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
  const secret = readFileSync(layout.authSecret, "utf8").trim();
  if (secret.length < 32) {
    throw new Error(`[offline] ${layout.authSecret} holds no usable secret (fewer than 32 characters); delete it to generate a new one`);
  }
  env.AUTH_SECRET = secret;
  return source;
}

/** Restricts a credentials file to its owner (no-op when it does not exist; ignored where unsupported). */
export function restrictToOwner(file: string): void {
  if (!existsSync(file)) return;
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows has no POSIX modes; the user's profile directory is private there.
  }
}
