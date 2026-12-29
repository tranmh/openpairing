import { getServerBaseUrl } from "@/lib/url/server-base-url";

/**
 * Derive the canonical site URL from the incoming request, falling back to
 * NEXT_PUBLIC_BASE_URL, then the hardcoded prod URL (getServerBaseUrl) so a
 * malformed request.url can never yield a localhost link in production.
 */
export function getBaseUrl(request: Request): string {
  if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL;
  try {
    const url = new URL(request.url);
    return `${url.protocol}//${url.host}`;
  } catch {
    return getServerBaseUrl();
  }
}
