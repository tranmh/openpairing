/**
 * What the Offline & Sync page's LAN card shows (docs/plans/offline-single-
 * binary.md, Phase 4 A): what runs now, the stored switches, this machine's
 * addresses with their links, and the QR code of the link slips and kiosk
 * screens use. Offline profile only.
 */
import { generateQRCodeDataURL } from "@/lib/qr";
import { lanStatus } from "./lan";
import { lanUrl, type LanAddress } from "./lan-addresses";
import type { LanSettings } from "./lan-settings";

export interface LanView {
  running: boolean;
  restartNeeded: boolean;
  settings: LanSettings;
  port: string;
  addresses: Array<LanAddress & { url: string }>;
  baseUrl: string | null;
  /** PNG data URL of `baseUrl`, or null. */
  qr: string | null;
  /** This start took another port than the stored one: the port slips were printed for (finding 87c). */
  portMovedFrom: string | null;
}

export async function lanView(): Promise<LanView> {
  const status = lanStatus();
  const port = status.port ?? "3000";
  return {
    running: status.running,
    restartNeeded: status.restartNeeded,
    settings: status.settings,
    port,
    addresses: status.addresses.map((a) => ({ ...a, url: lanUrl(a.address, port) })),
    baseUrl: status.baseUrl,
    qr: status.baseUrl ? await generateQRCodeDataURL(status.baseUrl) : null,
    portMovedFrom: status.portMovedFrom,
  };
}
