import { describe, it, expect } from "vitest";
import {
  magicLinkEmail,
  registrationReceivedEmail,
  registrationApprovedEmail,
  registrationRejectedEmail,
  resultConfirmationRequestEmail,
} from "../email-templates";

describe("email-templates", () => {
  describe("magicLinkEmail", () => {
    it("returns a non-empty HTML string", async () => {
      const html = await magicLinkEmail("Test Tournament", "https://example.com/portal");
      expect(html).toContain("<");
      expect(html.length).toBeGreaterThan(0);
    });

    it("includes the tournament name", async () => {
      const html = await magicLinkEmail("Chess Open 2026", "https://example.com");
      expect(html).toContain("Chess Open 2026");
    });

    it("includes the portal URL", async () => {
      const url = "https://example.com/portal?token=abc123";
      const html = await magicLinkEmail("Test", url);
      expect(html).toContain(url);
    });

});

  describe("registrationReceivedEmail", () => {
    it("includes tournament and player names", async () => {
      const html = await registrationReceivedEmail("Open 2026", "John Doe");
      expect(html).toContain("Open 2026");
      expect(html).toContain("John Doe");
    });
  });

  describe("registrationApprovedEmail", () => {
    it("includes tournament name, player name, and portal link", async () => {
      const html = await registrationApprovedEmail(
        "Open 2026",
        "Jane Smith",
        "https://example.com/portal"
      );
      expect(html).toContain("Open 2026");
      expect(html).toContain("Jane Smith");
      expect(html).toContain("https://example.com/portal");
      expect(html).toContain("email.registrationApproved");
    });
  });

  describe("registrationRejectedEmail", () => {
    it("includes tournament and player names", async () => {
      const html = await registrationRejectedEmail("Open 2026", "Bob");
      expect(html).toContain("Open 2026");
      expect(html).toContain("Bob");
    });

    it("includes rejection note when provided", async () => {
      const html = await registrationRejectedEmail(
        "Open 2026",
        "Bob",
        "Age restriction"
      );
      expect(html).toContain("Age restriction");
    });

    it("omits note section when not provided", async () => {
      const html = await registrationRejectedEmail("Open 2026", "Bob");
      expect(html).not.toContain("Age restriction");
    });
  });

  describe("resultConfirmationRequestEmail", () => {
    it("includes all required information", async () => {
      const html = await resultConfirmationRequestEmail(
        "Championship",
        "Alice",
        "1 - 0",
        "https://example.com/portal"
      );
      expect(html).toContain("Championship");
      expect(html).toContain("Alice");
      expect(html).toContain("1 - 0");
      expect(html).toContain("https://example.com/portal");
    });
  });

  describe("XSS prevention", () => {
    const xssScript = '<script>alert("xss")</script>';
    const xssImg = '<img src=x onerror=alert(1)>';
    const specialChars = 'O\'Brien & Co <b>bold</b>';

    it("escapes script tags in tournament name (magicLinkEmail)", async () => {
      const html = await magicLinkEmail(xssScript, "https://example.com");
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
    });

    it("escapes HTML in player name (registrationReceivedEmail)", async () => {
      const html = await registrationReceivedEmail("Tournament", xssImg);
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;img");
    });

    it("escapes special chars in player name (registrationApprovedEmail)", async () => {
      const html = await registrationApprovedEmail(
        "Tournament",
        specialChars,
        "https://example.com"
      );
      expect(html).not.toContain("<b>bold</b>");
      expect(html).toContain("&amp;");
      expect(html).toContain("&lt;b&gt;");
    });

    it("escapes rejection note (registrationRejectedEmail)", async () => {
      const html = await registrationRejectedEmail("Tournament", "Bob", xssScript);
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
    });

    it("escapes opponent name (resultConfirmationRequestEmail)", async () => {
      const html = await resultConfirmationRequestEmail(
        "Tournament",
        xssImg,
        "1 - 0",
        "https://example.com"
      );
      expect(html).not.toContain("<img");
      expect(html).toContain("&lt;img");
    });

    it("escapes tournament name in all templates", async () => {
      const templates = await Promise.all([
        magicLinkEmail(xssScript, "https://example.com"),
        registrationReceivedEmail(xssScript, "Player"),
        registrationApprovedEmail(xssScript, "Player", "https://example.com"),
        registrationRejectedEmail(xssScript, "Player"),
        resultConfirmationRequestEmail(
          xssScript,
          "Opponent",
          "1-0",
          "https://example.com"
        ),
      ]);
      for (const html of templates) {
        expect(html).not.toContain("<script>");
      }
    });

    it("preserves unicode characters", async () => {
      const html = await registrationReceivedEmail("Turnier", "José García 李明");
      expect(html).toContain("José García 李明");
    });

    it("handles empty strings without breaking HTML", async () => {
      const html = await registrationRejectedEmail("", "", "");
      expect(html).toContain("<div");
      expect(html).toContain("</div>");
    });
  });
});
