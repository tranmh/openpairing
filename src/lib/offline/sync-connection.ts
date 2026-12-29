/**
 * The binary's connection to openpairing.org (docs/plans/offline-single-
 * binary.md, Phase 3b, "Token storage"): the server's base URL, the
 * arbiter's personal API token and who it belongs to, in one `AppSetting`
 * row of the LOCAL database (`offline.connection`; not an `APP_SETTINGS`
 * entry — that registry is the hosted SUPER_ADMIN switches).
 *
 * The token is stored encrypted (AES-256-GCM) with a key kept in a file of
 * the data directory (`sync-key`, mode 0600, ./installation.ts). What this
 * protects against: a copied or attached database (a backup of the `db/`
 * folder, a database file sent for support, a PGlite dump) does not leak a
 * usable token without the key file. What it does NOT protect against:
 * anyone who can read the whole data directory as this user (key and
 * ciphertext together) — the same person can read `admin.yml` and the
 * database anyway; and a running server process (it decrypts the token for
 * every sync call). The token itself is revocable on openpairing.org
 * (Account → API tokens); "Disconnect" deletes the row here.
 *
 * The token never appears in a log, an error message or an API answer of
 * the local routes (`publicConnection` drops it).
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";

export const CONNECTION_SETTING_KEY = "offline.connection";

/** Additional authenticated data: binds the ciphertext to its purpose and format version. */
const AAD = Buffer.from("openpairing-sync-token:v1");

export interface SealedToken {
  iv: string;
  tag: string;
  data: string;
}

/**
 * The AAD of a token bound to the server URL it was verified against
 * (finding 71 (b)): a stored connection whose URL was changed by anything
 * but `connect` (which verifies URL + token together) opens to null — the
 * token is never sent to another server.
 */
function aadFor(boundTo: string | undefined): Buffer {
  return boundTo === undefined ? AAD : Buffer.concat([AAD, Buffer.from(`\n${boundTo}`, "utf8")]);
}

/**
 * Encrypt `token` with the 32-byte `key` (a fresh 12-byte IV each time);
 * `boundTo` = the server URL the token belongs to (the binary always passes
 * it: `openToken` with another URL fails).
 */
export function sealToken(token: string, key: Buffer, boundTo?: string): SealedToken {
  if (key.length !== 32) throw new Error("sync key must be 32 bytes");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aadFor(boundTo));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

/** Decrypt a sealed token; null when the key is another one, the data was changed or `boundTo` is not the URL it was sealed for. */
export function openToken(sealed: SealedToken, key: Buffer, boundTo?: string): string | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
    decipher.setAAD(aadFor(boundTo));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Who the token belongs to on the server, as the server answered at connect. */
export interface RemoteAccount {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
}

export interface StoredConnection {
  baseUrl: string;
  token: SealedToken;
  account: RemoteAccount;
  connectedAt: string;
}

/** The connection without the token: what the local routes may answer. */
export interface PublicConnection {
  baseUrl: string;
  account: RemoteAccount;
  connectedAt: string;
}

export function publicConnection(c: StoredConnection): PublicConnection {
  return { baseUrl: c.baseUrl, account: c.account, connectedAt: c.connectedAt };
}

function parseStored(value: string): StoredConnection | null {
  try {
    const raw = JSON.parse(value) as Partial<StoredConnection>;
    if (typeof raw.baseUrl !== "string" || !raw.token || !raw.account || typeof raw.account.id !== "string") return null;
    return raw as StoredConnection;
  } catch {
    return null;
  }
}

type SettingClient = Pick<PrismaClient, "appSetting">;

export async function readConnection(client: SettingClient): Promise<StoredConnection | null> {
  const row = await client.appSetting.findUnique({ where: { key: CONNECTION_SETTING_KEY } });
  return row ? parseStored(row.value) : null;
}

export async function writeConnection(client: SettingClient, connection: StoredConnection): Promise<void> {
  const value = JSON.stringify(connection);
  await client.appSetting.upsert({
    where: { key: CONNECTION_SETTING_KEY },
    create: { key: CONNECTION_SETTING_KEY, value },
    update: { value },
  });
}

/** "Disconnect": the row (and with it the encrypted token) is gone. */
export async function deleteConnection(client: SettingClient): Promise<void> {
  await client.appSetting.deleteMany({ where: { key: CONNECTION_SETTING_KEY } });
}
