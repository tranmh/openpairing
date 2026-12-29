import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { Footer } from "@/components/nav/footer";
import { ImpersonationBanner } from "@/components/impersonation-banner";
import { ServiceWorkerRegister } from "@/components/pwa/sw-register";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { isRtlLocale } from "@/i18n/config";
import { isOffInOfflineProfile } from "@/lib/offline/features";
import {
  BRAND_TITLE_TEMPLATE,
  BRAND_TITLE_DEFAULT,
} from "@/lib/metadata/page-title";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("manifest");
  // Anchor relative og/twitter image URLs so Next stops warning during dev.
  // Hardcoded to the canonical prod URL in production (see getServerBaseUrl);
  // dev overrides via NEXTAUTH_URL.
  const base = getServerBaseUrl();
  return {
    metadataBase: new URL(base),
    title: {
      template: BRAND_TITLE_TEMPLATE,
      default: BRAND_TITLE_DEFAULT,
    },
    description: t("description"),
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "OpenPairing",
    },
    formatDetection: {
      telephone: false,
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1a1a" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();

  // Self-hosted Umami analytics (cookie-less; docs/plans/traffic-analytics.md).
  // Read at request time on the server — deliberately NOT NEXT_PUBLIC_*: the
  // Docker image is built on the dev machine (deploy.sh step 0a), so build-time
  // inlining would bake dev values into the prod image.
  // Off in the offline profile (docs/plans/offline-single-binary.md).
  const analyticsOff = isOffInOfflineProfile("trafficAnalytics");
  const umamiScriptUrl = process.env.UMAMI_SCRIPT_URL;
  const umamiWebsiteId = process.env.UMAMI_WEBSITE_ID;

  return (
    <html
      lang={locale}
      dir={isRtlLocale(locale) ? "rtl" : "ltr"}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <NextIntlClientProvider messages={messages}>
          <ImpersonationBanner />
          {/* `<main>` provides the page-level landmark every accessibility
              audit (axe + Playwright getByRole("main")) needs. Wrapping all
              page content here means individual pages don't have to repeat
              the wrapper, and the page-owned `<Navbar />` lives inside main
              which is acceptable for our single-region pages. */}
          <main className="flex-1 flex flex-col">{children}</main>
          <Footer />
        </NextIntlClientProvider>
        <Toaster />
        <ServiceWorkerRegister />
        {!analyticsOff && umamiScriptUrl && umamiWebsiteId && (
          <Script
            src={umamiScriptUrl}
            data-website-id={umamiWebsiteId}
            strategy="afterInteractive"
          />
        )}
      </body>
    </html>
  );
}
