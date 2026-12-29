import {
  KIOSK_VIEW_TOKENS,
  KIOSK_INTERVAL_MIN,
  KIOSK_INTERVAL_MAX,
  KIOSK_TITLE_MAX,
  KIOSK_EXTERNAL_URL_MAX,
  type KioskConfig,
  type KioskView,
  type KioskViewToken,
} from "@/lib/validations/kiosk-config";

export type {
  KioskConfig,
  KioskView,
  KioskViewToken,
} from "@/lib/validations/kiosk-config";

export const DEFAULT_KIOSK_CONFIG: KioskConfig = {
  views: [
    { kind: "builtin", token: "standings" },
    { kind: "builtin", token: "pairings" },
    { kind: "builtin", token: "latest" },
  ],
  rotate: true,
  interval: 30,
  title: null,
  submit: false,
  showHeader: true,
};

type RawSearchParams =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function firstValue(params: RawSearchParams, key: string): string | null {
  if (params instanceof URLSearchParams) {
    return params.get(key);
  }
  const v = params[key];
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

function tryDecodeBase64Url(s: string): string | null {
  // Reject any chars outside base64url alphabet.
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    return Buffer.from(s, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

function parseExternalView(raw: string): KioskView | null {
  if (!raw.startsWith("ext:")) return null;
  const encoded = raw.slice(4);
  if (!encoded) return null;
  const url = tryDecodeBase64Url(encoded);
  if (!url) return null;
  if (url.length > KIOSK_EXTERNAL_URL_MAX) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return { kind: "external", url };
}

function parseViewToken(raw: string): KioskView | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("ext:")) return parseExternalView(trimmed);
  if ((KIOSK_VIEW_TOKENS as readonly string[]).includes(trimmed)) {
    return { kind: "builtin", token: trimmed as KioskViewToken };
  }
  return null;
}

function dedupeViews(views: KioskView[]): KioskView[] {
  const seen = new Set<string>();
  const out: KioskView[] = [];
  for (const v of views) {
    const key = v.kind === "builtin" ? `b:${v.token}` : `e:${v.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function parseViews(raw: string | null): KioskView[] {
  if (!raw) return DEFAULT_KIOSK_CONFIG.views;
  const parts = raw.split(",");
  const views: KioskView[] = [];
  for (const part of parts) {
    const v = parseViewToken(part);
    if (v) views.push(v);
  }
  const deduped = dedupeViews(views);
  return deduped.length > 0 ? deduped : DEFAULT_KIOSK_CONFIG.views;
}

function parseInterval(raw: string | null): number {
  if (!raw) return DEFAULT_KIOSK_CONFIG.interval;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_KIOSK_CONFIG.interval;
  const i = Math.floor(n);
  if (i < KIOSK_INTERVAL_MIN) return KIOSK_INTERVAL_MIN;
  if (i > KIOSK_INTERVAL_MAX) return KIOSK_INTERVAL_MAX;
  return i;
}

function parseBool(raw: string | null, fallback: boolean): boolean {
  if (raw === "1") return true;
  if (raw === "0") return false;
  return fallback;
}

function parseTitle(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.length <= KIOSK_TITLE_MAX) return raw;
  // Cut at the cap, but never between the two halves of a surrogate pair
  // (an emoji at position 80 would leave a lone high surrogate, drawn as "�").
  const last = raw.charCodeAt(KIOSK_TITLE_MAX - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? KIOSK_TITLE_MAX - 1 : KIOSK_TITLE_MAX;
  return raw.slice(0, end);
}

export function parseKioskConfig(params: RawSearchParams): KioskConfig {
  return {
    views: parseViews(firstValue(params, "views")),
    rotate: parseBool(firstValue(params, "rotate"), DEFAULT_KIOSK_CONFIG.rotate),
    interval: parseInterval(firstValue(params, "interval")),
    title: parseTitle(firstValue(params, "title")),
    submit: parseBool(firstValue(params, "submit"), DEFAULT_KIOSK_CONFIG.submit),
    showHeader: parseBool(
      firstValue(params, "showHeader"),
      DEFAULT_KIOSK_CONFIG.showHeader
    ),
  };
}
