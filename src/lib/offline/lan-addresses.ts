/**
 * This machine's addresses on the venue network (docs/plans/offline-single-
 * binary.md, Phase 4 A): which address to print on access slips, show on the
 * Offline & Sync page and in the launcher's console, and which `Host` names
 * the request guard accepts when "allow other devices" is on.
 *
 * Pure ranking (`rankLanAddresses`) over `os.networkInterfaces()`'s shape, so
 * the launcher (bundled) and the server share it. Most likely first:
 * private IPv4 (192.168/16, then 10/8, then 172.16/12) of a physical adapter
 * (Wi-Fi / Ethernet names first); adapters of virtual machines, containers
 * and VPNs (docker, veth, vboxnet, vmnet, Hyper-V's vEthernet, WSL, tun / tap,
 * WireGuard, Tailscale, ZeroTier …) last; link-local (169.254/16) and
 * loopback never. IPv4 only for links: a phone on the venue Wi-Fi always has
 * IPv4, an IPv6 link needs brackets nobody types.
 */
import os from "node:os";

export interface NetworkInterfaceInfoLike {
  address: string;
  family: string | number;
  internal: boolean;
}

export interface LanAddress {
  address: string;
  /** The adapter's name as the system calls it. */
  interfaceName: string;
  /** A virtual machine / container / VPN adapter: listed, never preferred. */
  virtual: boolean;
}

const VIRTUAL_ADAPTER_RE =
  /^(docker|br-|veth|virbr|vboxnet|vmnet|tun|tap|wg|utun|zt|tailscale|lxc|lxd|cni|flannel|podman|kube|anpi|awdl|llw|bridge)|virtualbox|vmware|hyper-v|vethernet|wsl|loopback|bluetooth|tailscale|zerotier|wireguard|openvpn|vpn/i;
const PHYSICAL_ADAPTER_RE = /^(wl|wlan|wlp|en|eth)|wi-?fi|wlan|ethernet|wireless/i;

function ipv4(info: NetworkInterfaceInfoLike): boolean {
  return info.family === "IPv4" || info.family === 4;
}

function privateRank(address: string): number {
  const [a, b] = address.split(".").map(Number);
  if (a === 192 && b === 168) return 0;
  if (a === 10) return 1;
  if (a === 172 && b >= 16 && b <= 31) return 2;
  if (a === 100 && b >= 64 && b <= 127) return 4; // carrier-grade NAT: VPN overlays mostly
  return 3;
}

/** The IPv4 addresses other devices may reach, most likely first. */
export function rankLanAddresses(interfaces: Record<string, NetworkInterfaceInfoLike[] | undefined>): LanAddress[] {
  const out: Array<LanAddress & { score: number; order: number }> = [];
  let order = 0;
  for (const [name, infos] of Object.entries(interfaces)) {
    for (const info of infos ?? []) {
      order += 1;
      if (info.internal || !ipv4(info)) continue;
      if (info.address.startsWith("127.") || info.address.startsWith("169.254.")) continue;
      const virtual = VIRTUAL_ADAPTER_RE.test(name);
      const score = (virtual ? 100 : 0) + privateRank(info.address) * 10 + (PHYSICAL_ADAPTER_RE.test(name) ? 0 : 5);
      out.push({ address: info.address, interfaceName: name, virtual, score, order });
    }
  }
  out.sort((x, y) => x.score - y.score || x.order - y.order);
  return out.map(({ address, interfaceName, virtual }) => ({ address, interfaceName, virtual }));
}

/**
 * Every non-loopback name this machine answers to (the request guard's LAN
 * `Host` list): every IPv4 and IPv6 address of every adapter (IPv6 in
 * brackets, zone id dropped), the host name and `<host name>.local`. Lower case.
 */
export function ownHostnames(
  interfaces: Record<string, NetworkInterfaceInfoLike[] | undefined>,
  hostname: string,
): string[] {
  const names = new Set<string>();
  for (const infos of Object.values(interfaces)) {
    for (const info of infos ?? []) {
      if (info.internal) continue;
      const a = info.address.toLowerCase().split("%")[0];
      names.add(ipv4(info) ? a : `[${a}]`);
    }
  }
  const host = hostname.trim().toLowerCase();
  if (host && host !== "localhost") {
    names.add(host);
    if (!host.endsWith(".local")) names.add(`${host.split(".")[0]}.local`);
  }
  return [...names];
}

/** `rankLanAddresses` of this machine right now. */
export function currentLanAddresses(): LanAddress[] {
  return rankLanAddresses(os.networkInterfaces() as Record<string, NetworkInterfaceInfoLike[] | undefined>);
}

/** The address to print: the stored preference when it is still one of ours, else the best ranked; null without a network. */
export function preferredLanAddress(addresses: readonly LanAddress[], preferred?: string | null): string | null {
  if (preferred && addresses.some((a) => a.address === preferred)) return preferred;
  return addresses[0]?.address ?? null;
}

/** `http://<address>:<port>` (IPv4 only, see above). */
export function lanUrl(address: string, port: number | string): string {
  return `http://${address}:${port}`;
}
