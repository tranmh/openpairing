/**
 * "Allow other devices on this network" in the launcher
 * (docs/plans/offline-single-binary.md, Phase 4 A): whether this start
 * listens on every interface, on which port, and what the console says.
 *
 * The switch lives in `<data dir>/lan.json` (`src/lib/offline/lan-settings.ts`,
 * shared with the server's Offline & Sync page); `--lan` / `--no-lan`
 * override it for one start. With the LAN on the port is fixed (printed
 * slips name it): the stored one, else 3000; a busy one falls back to the
 * next free with a warning and the new one is stored.
 */
import QRCode from "qrcode";
import { currentLanAddresses, lanUrl, preferredLanAddress, type LanAddress } from "../../src/lib/offline/lan-addresses";
import { LAN_DEFAULT_PORT, readLanSettings, writeLanSettings, type LanSettings } from "../../src/lib/offline/lan-settings";
import type { Messages } from "./messages";

/** This start's LAN decision: the flag wins over the stored switch. */
export function lanEnabled(flag: boolean | undefined, settings: LanSettings): boolean {
  return flag ?? settings.allowOtherDevices;
}

/** The first port to try: `--port`, else (LAN on) the stored one or 3000, else 3000. */
export function firstPort(explicit: number | undefined, lan: boolean, settings: LanSettings, fallback: number): number {
  if (explicit !== undefined) return explicit;
  if (lan) return settings.port ?? LAN_DEFAULT_PORT;
  return fallback;
}

export function readSettings(dataDir: string): LanSettings {
  return readLanSettings(dataDir);
}

/** Stores the port used with the LAN on (unchanged → no write). */
export function rememberLanPort(dataDir: string, settings: LanSettings, port: number): void {
  if (settings.port !== port) writeLanSettings(dataDir, { port });
}

/** A QR code of `url` for a terminal (two rows per character line), or "" when it cannot be drawn. */
export async function terminalQr(url: string): Promise<string> {
  try {
    return await QRCode.toString(url, { type: "terminal", small: true });
  } catch {
    return "";
  }
}

export interface LanConsoleInput {
  t: Messages;
  port: number;
  wantedPort: number;
  addresses: readonly LanAddress[];
  preferred: string | null;
  platform: NodeJS.Platform;
  exe: string;
  /** The QR drawing of the first address (empty: not drawn, e.g. no terminal). */
  qr: string;
}

/** The console lines of a start with the LAN on (pure). */
export function lanConsoleLines(input: LanConsoleInput): string[] {
  const { t } = input;
  const lines: string[] = [];
  if (input.port !== input.wantedPort) lines.push(t.lanPortFallback(input.wantedPort, input.port));
  if (input.addresses.length === 0) {
    lines.push(t.lanNoAddress);
  } else {
    lines.push(t.lanHeading);
    const first = preferredLanAddress(input.addresses, input.preferred);
    const ordered = [...input.addresses].sort((a, b) => (a.address === first ? -1 : b.address === first ? 1 : 0));
    for (const a of ordered) lines.push(t.lanAddress(lanUrl(a.address, input.port), a.interfaceName, a.virtual));
    if (input.qr) {
      lines.push(t.lanQr);
      lines.push(input.qr.replace(/\n+$/, ""));
    }
  }
  lines.push(t.lanPlainHttp);
  if (input.platform === "win32") lines.push(t.lanWindowsFirewall(input.exe));
  return lines;
}

export { currentLanAddresses, lanUrl, preferredLanAddress };
