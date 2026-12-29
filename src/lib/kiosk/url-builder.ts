import {
  DEFAULT_KIOSK_CONFIG,
  type KioskConfig,
  type KioskView,
} from "@/lib/kiosk/parse-config";

function encodeView(view: KioskView): string {
  if (view.kind === "builtin") return view.token;
  return "ext:" + Buffer.from(view.url, "utf8").toString("base64url");
}

function viewsEqual(a: KioskConfig["views"], b: KioskConfig["views"]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => {
    const w = b[i];
    if (v.kind !== w.kind) return false;
    if (v.kind === "builtin" && w.kind === "builtin") return v.token === w.token;
    if (v.kind === "external" && w.kind === "external") return v.url === w.url;
    return false;
  });
}

export function serializeKioskConfig(config: KioskConfig): URLSearchParams {
  const params = new URLSearchParams();

  if (!viewsEqual(config.views, DEFAULT_KIOSK_CONFIG.views)) {
    params.set("views", config.views.map(encodeView).join(","));
  }
  if (config.rotate !== DEFAULT_KIOSK_CONFIG.rotate) {
    params.set("rotate", config.rotate ? "1" : "0");
  }
  if (config.interval !== DEFAULT_KIOSK_CONFIG.interval) {
    params.set("interval", String(config.interval));
  }
  if (config.title !== DEFAULT_KIOSK_CONFIG.title && config.title) {
    params.set("title", config.title);
  }
  if (config.submit !== DEFAULT_KIOSK_CONFIG.submit) {
    params.set("submit", config.submit ? "1" : "0");
  }
  if (config.showHeader !== DEFAULT_KIOSK_CONFIG.showHeader) {
    params.set("showHeader", config.showHeader ? "1" : "0");
  }

  return params;
}

export function buildKioskUrl(basePath: string, config: KioskConfig): string {
  const params = serializeKioskConfig(config);
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
