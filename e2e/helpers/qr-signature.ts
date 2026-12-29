/**
 * Mirror of `generateCheckInSignature` in src/lib/qr.ts so e2e specs can
 * forge a valid QR-scan URL without dynamically importing the production
 * module — the prod module pulls in `qrcode` which is CJS-only and
 * Playwright's ESM-strict context refuses to load it at runtime.
 *
 * If src/lib/qr.ts ever changes the signing format (e.g. swaps to HMAC-512
 * or adds a salt), update this helper in lockstep — the contract is a
 * one-liner. There's a unit test (src/lib/__tests__/qr.test.ts) that
 * validates the prod signing function in isolation; this helper is the
 * test-side counterpart.
 */
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function readQrSecret(): string {
  if (process.env.QR_SECRET) return process.env.QR_SECRET;
  try {
    const envText = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envText.split("\n")) {
      const m = line.match(/^QR_SECRET=(.*)$/);
      if (m) {
        const value = m[1].replace(/^"|"$/g, "");
        // An empty `QR_SECRET=` line is falsy on the server side
        // (`secret || default` in src/lib/qr.ts#getQrSecret), so the server
        // signs with the default. Mirror that exactly: only honour a
        // non-empty value, otherwise fall through to the same default the
        // server uses. (A bare `QR_SECRET=` that returns "" here would make
        // the test sign with the empty string while the server signs with
        // the default → every QR-scan rejected as a forgery: HTTP 403.)
        if (value) return value;
      }
    }
  } catch {
    // ignore — fall through to default
  }
  // The prod default in src/lib/qr.ts when not in production.
  return "default-qr-secret-change-me";
}

export function generateCheckInSignature(
  playerId: string,
  tournamentId: string,
): string {
  return crypto
    .createHmac("sha256", readQrSecret())
    .update(`${playerId}:${tournamentId}`)
    .digest("hex");
}
