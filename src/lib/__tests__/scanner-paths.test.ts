import { describe, test, expect } from "vitest";
import { isScannerProbePath } from "@/lib/scanner-paths";

describe("isScannerProbePath", () => {
  describe("blocks known vulnerability-scanner probes", () => {
    test.each([
      // The production alert that motivated this: Joomla SP Page Builder probe
      "/index.php",
      "/administrator/index.php",
      "/xmlrpc.php",
      "/info.PHP",
      "/shell.php7",
      // WordPress probes
      "/wp-login.php",
      "/wp-admin",
      "/wp-admin/setup-config.php",
      "/wp-content/plugins/foo/bar.php",
      "/wp-includes/wlwmanifest.xml",
      "/wordpress/wp-login.php",
      // Other server-tech probes
      "/cgi-bin/luci",
      "/phpmyadmin",
      "/phpMyAdmin/index.php",
      "/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php",
      "/owa/auth/logon.aspx",
      "/login.asp",
      "/manager/html.jsp",
      "/cfide/administrator/index.cfm",
      // Secret-file probes
      "/.env",
      "/.env.production",
      "/api/.env",
      "/.git/config",
      "/.git",
      "/.aws/credentials",
      "/.DS_Store",
      "/config/.htaccess",
    ])("%s", (pathname) => {
      expect(isScannerProbePath(pathname)).toBe(true);
    });
  });

  describe("allows legitimate application paths", () => {
    test.each([
      "/",
      "/tournaments",
      "/tournaments/abc-123/rounds/2",
      "/api/tournaments/abc/players",
      "/public/tournaments/my-open-2026",
      "/public/kiosk/my-open-2026",
      "/login",
      "/register",
      "/account/change-password",
      "/manifest.webmanifest",
      "/robots.txt",
      "/sitemap.xml",
      // .well-known is a legitimate dotted path (security.txt, PKI, etc.)
      "/.well-known/security.txt",
      // Names merely containing scanner-ish substrings must not match
      "/tournaments/php-open-2026",
      "/players/env-gruber",
      "/tournaments/wp-masters", // starts with "wp-" but is a slug segment
      "/help/asp-chess-club",
    ])("%s", (pathname) => {
      expect(isScannerProbePath(pathname)).toBe(false);
    });
  });
});
