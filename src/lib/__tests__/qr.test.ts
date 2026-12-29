import { describe, it, expect, vi } from "vitest";
import {
  generateCheckInSignature,
  verifyCheckInSignature,
  generateCheckInUrl,
  generateQRCodeSVG,
  generateQRCodeDataURL,
} from "../qr";

describe("qr", () => {
  const playerId = "player-123";
  const tournamentId = "tournament-456";

  describe("generateCheckInSignature", () => {
    it("produces a hex string", () => {
      const sig = generateCheckInSignature(playerId, tournamentId);
      expect(sig).toMatch(/^[0-9a-f]+$/);
    });

    it("is deterministic for same inputs", () => {
      const s1 = generateCheckInSignature(playerId, tournamentId);
      const s2 = generateCheckInSignature(playerId, tournamentId);
      expect(s1).toBe(s2);
    });

    it("differs for different players", () => {
      const s1 = generateCheckInSignature("player-a", tournamentId);
      const s2 = generateCheckInSignature("player-b", tournamentId);
      expect(s1).not.toBe(s2);
    });

    it("differs for different tournaments", () => {
      const s1 = generateCheckInSignature(playerId, "tournament-a");
      const s2 = generateCheckInSignature(playerId, "tournament-b");
      expect(s1).not.toBe(s2);
    });
  });

  describe("verifyCheckInSignature", () => {
    it("accepts a valid signature", () => {
      const sig = generateCheckInSignature(playerId, tournamentId);
      expect(verifyCheckInSignature(playerId, tournamentId, sig)).toBe(true);
    });

    it("rejects a tampered playerId", () => {
      const sig = generateCheckInSignature(playerId, tournamentId);
      expect(
        verifyCheckInSignature("tampered-player", tournamentId, sig)
      ).toBe(false);
    });

    it("rejects a tampered tournamentId", () => {
      const sig = generateCheckInSignature(playerId, tournamentId);
      expect(
        verifyCheckInSignature(playerId, "tampered-tournament", sig)
      ).toBe(false);
    });

    it("rejects a completely wrong signature", () => {
      expect(
        verifyCheckInSignature(
          playerId,
          tournamentId,
          "0000000000000000000000000000000000000000000000000000000000000000"
        )
      ).toBe(false);
    });

    it("returns false for non-hex signature instead of crashing", () => {
      expect(
        verifyCheckInSignature(playerId, tournamentId, "not-hex!!!")
      ).toBe(false);
    });

    it("returns false for empty signature instead of crashing", () => {
      expect(verifyCheckInSignature(playerId, tournamentId, "")).toBe(false);
    });

    it("returns false for wrong-length hex instead of crashing", () => {
      expect(
        verifyCheckInSignature(playerId, tournamentId, "abcd")
      ).toBe(false);
    });
  });

  describe("generateCheckInUrl", () => {
    it("includes playerId and sig query params", () => {
      const url = generateCheckInUrl(
        "https://example.com",
        "my-tournament",
        playerId,
        tournamentId
      );
      expect(url).toContain(`playerId=${playerId}`);
      expect(url).toContain("sig=");
      expect(url).toContain("/api/public/tournaments/my-tournament/check-in/qr-scan");
    });

    it("produces a valid URL", () => {
      const url = generateCheckInUrl(
        "https://example.com",
        "slug",
        playerId,
        tournamentId
      );
      expect(() => new URL(url)).not.toThrow();
    });
  });

  describe("generateQRCodeSVG", () => {
    it("returns an SVG string", async () => {
      const svg = await generateQRCodeSVG("https://example.com");
      expect(svg).toContain("<svg");
      expect(svg).toContain("</svg>");
    });

    it("works with long data strings", async () => {
      const longUrl = "https://example.com/" + "a".repeat(500);
      const svg = await generateQRCodeSVG(longUrl);
      expect(svg).toContain("<svg");
    });
  });

  describe("QR_SECRET validation", () => {
    it("throws in production when QR_SECRET is not set", () => {
      const origSecret = process.env.QR_SECRET;
      try {
        vi.stubEnv("NODE_ENV", "production");
        delete process.env.QR_SECRET;
        expect(() => generateCheckInSignature("p1", "t1")).toThrow(
          "QR_SECRET environment variable must be set in production"
        );
      } finally {
        vi.unstubAllEnvs();
        if (origSecret !== undefined) process.env.QR_SECRET = origSecret;
        else delete process.env.QR_SECRET;
      }
    });

    it("works in non-production without QR_SECRET", () => {
      const origSecret = process.env.QR_SECRET;
      try {
        delete process.env.QR_SECRET;
        expect(() => generateCheckInSignature("p1", "t1")).not.toThrow();
      } finally {
        if (origSecret !== undefined) process.env.QR_SECRET = origSecret;
        else delete process.env.QR_SECRET;
      }
    });
  });

  describe("generateQRCodeDataURL", () => {
    it("returns a data URL for a PNG image", async () => {
      const dataUrl = await generateQRCodeDataURL("https://example.com");
      expect(dataUrl).toMatch(/^data:image\/png;base64,/);
    });
  });
});
