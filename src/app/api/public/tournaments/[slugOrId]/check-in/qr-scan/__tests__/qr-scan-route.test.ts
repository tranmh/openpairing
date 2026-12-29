/// <reference types="vitest/globals" />
import { describe, it, expect, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() =>
    Promise.resolve((key: string, values?: Record<string, unknown>) => {
      if (key === "scanSuccessMessage") {
        return `Checked in for ${values?.tournamentName}`;
      }
      if (key === "scanSuccessHeading") {
        return "Check-in successful";
      }
      return key;
    })
  ),
}));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(),
}));
vi.mock("@/lib/qr", () => ({
  verifyCheckInSignature: vi.fn(() => true),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findUnique: vi.fn(),
    },
    checkIn: {
      upsert: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";

const mockResolve = vi.mocked(resolvePublicTournamentForApi);
const mockFindPlayer = vi.mocked(db.player.findUnique);
const mockUpsertCheckIn = vi.mocked(db.checkIn.upsert);

const params = Promise.resolve({ slugOrId: "open-2026" });

function makeRequest(playerId: string, sig: string): Request {
  return new Request(
    `https://example.test/api/public/tournaments/open-2026/check-in/qr-scan?playerId=${playerId}&sig=${sig}`
  );
}

async function callGet(playerId = "p1", sig = "valid-sig") {
  const { GET } = await import("../route");
  const res = (await GET(makeRequest(playerId, sig), { params })) as Response;
  const html = await res.text();
  return { res, html };
}

describe("check-in qr-scan route", () => {
  // The guard ladder (check-in disabled → 403 checkInNotEnabled before the
  // signature check, the HMAC over the resolved tournament id, the player of
  // another tournament → 404) is driven in qr-scan-behavior.test.ts.

  describe("XSS protection in the HTML success page", () => {
    it("escapes a malicious player.name (stored XSS)", async () => {
      mockResolve.mockResolvedValue({
        id: "t1",
        name: "Open 2026",
        checkInEnabled: true,
      } as never);
      mockFindPlayer.mockResolvedValue({
        id: "p1",
        tournamentId: "t1",
        name: '<img src=x onerror="alert(1)">',
      } as never);
      mockUpsertCheckIn.mockResolvedValue({} as never);

      const { html } = await callGet();

      expect(html).not.toContain("<img src=x onerror=");
      expect(html).toContain(
        "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"
      );
    });

    it("escapes a <script> payload in player.name", async () => {
      mockResolve.mockResolvedValue({
        id: "t1",
        name: "Open 2026",
        checkInEnabled: true,
      } as never);
      mockFindPlayer.mockResolvedValue({
        id: "p1",
        tournamentId: "t1",
        name: "<script>alert(document.cookie)</script>",
      } as never);
      mockUpsertCheckIn.mockResolvedValue({} as never);

      const { html } = await callGet();

      expect(html).not.toContain("<script>");
      expect(html).toContain(
        "&lt;script&gt;alert(document.cookie)&lt;/script&gt;"
      );
    });

    it("escapes a malicious tournament.name", async () => {
      mockResolve.mockResolvedValue({
        id: "t1",
        name: '<script>alert("tournament")</script>',
        checkInEnabled: true,
      } as never);
      mockFindPlayer.mockResolvedValue({
        id: "p1",
        tournamentId: "t1",
        name: "Alice",
      } as never);
      mockUpsertCheckIn.mockResolvedValue({} as never);

      const { html } = await callGet();

      expect(html).not.toContain('<script>alert("tournament")</script>');
      expect(html).toContain("&lt;script&gt;");
    });

    it("renders a normal player and tournament name unchanged", async () => {
      mockResolve.mockResolvedValue({
        id: "t1",
        name: "Open 2026",
        checkInEnabled: true,
      } as never);
      mockFindPlayer.mockResolvedValue({
        id: "p1",
        tournamentId: "t1",
        name: "Alice O'Connor",
      } as never);
      mockUpsertCheckIn.mockResolvedValue({} as never);

      const { html, res } = await callGet();

      expect(res.status).toBe(200);
      expect(html).toContain("Alice O&#39;Connor");
      expect(html).toContain("Open 2026");
    });
  });
});
