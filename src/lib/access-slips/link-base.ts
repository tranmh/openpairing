/**
 * The base URL a printed slip names (docs/plans/offline-single-binary.md,
 * Phase 4 C): hosted → the public site; offline → the LAN address while
 * "allow other devices" is on, else not reachable from a phone (the print
 * view then says to switch it on first).
 */
import { offlineSlipLinkBase, type SlipLinkBase } from "@/lib/offline/base-url";
import { getServerBaseUrl } from "@/lib/url/server-base-url";

export function slipLinkBase(): SlipLinkBase {
  return offlineSlipLinkBase() ?? { reachable: true, base: getServerBaseUrl() };
}
