import type { MetadataRoute } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { isRtlLocale } from "@/i18n/config";

// A Web App Manifest is a single document with one `name`/`description`/`lang`,
// so it can't bundle every locale at once. Reading the active locale via
// `getLocale()` (the same `NEXT_LOCALE`-cookie source the root layout uses)
// opts this route into dynamic rendering, so the installed PWA picks up the
// visitor's language. `output: "standalone"` permits this request-time API.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const locale = await getLocale();
  const t = await getTranslations("manifest");

  return {
    name: t("name"),
    short_name: t("shortName"),
    description: t("description"),
    lang: locale,
    dir: isRtlLocale(locale) ? "rtl" : "ltr",
    // "/" rather than a dashboard page: a player without an account installs
    // the app to get push notifications and must not land on the login
    // redirect. The scope covers the whole site, the worker's scope too.
    start_url: "/",
    scope: "/",
    display: "standalone",
    // The logo's background (public/icons/logo.md): the splash screen matches
    // the icon's tile.
    background_color: "#E9E3D6",
    theme_color: "#1a1a1a",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/icons/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
