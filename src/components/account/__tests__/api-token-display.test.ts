import { describe, it, expect } from "vitest";
import {
  MCP_TOKEN_PLACEHOLDER,
  buildMcpConfigSnippet,
  expiryOptionValue,
  formatTokenDate,
  parseExpiryOptionValue,
  scopeLabelKey,
  statusLabelKey,
  statusTagVariant,
} from "../api-token-display";
import { API_TOKEN_EXPIRY_PRESETS } from "@/lib/validations/api-token";

describe("statusTagVariant / statusLabelKey", () => {
  it("maps each status to a distinct, WCAG-AA .bg-tag variant", () => {
    expect(statusTagVariant("active")).toBe("ok");
    expect(statusTagVariant("expired")).toBe("warn");
    expect(statusTagVariant("revoked")).toBe("muted");
  });

  it("maps each status to its apiTokens.* label key", () => {
    expect(statusLabelKey("active")).toBe("statusActive");
    expect(statusLabelKey("expired")).toBe("statusExpired");
    expect(statusLabelKey("revoked")).toBe("statusRevoked");
  });
});

describe("scopeLabelKey", () => {
  it("labels both scopes", () => {
    expect(scopeLabelKey("READ")).toBe("scopeRead");
    expect(scopeLabelKey("READ_WRITE")).toBe("scopeReadWrite");
  });
});

describe("buildMcpConfigSnippet", () => {
  it("emits the mcpServers shape with /api/mcp and a Bearer header", () => {
    const parsed = JSON.parse(buildMcpConfigSnippet("https://op.example", "opk_abc"));
    expect(parsed).toEqual({
      mcpServers: {
        openpairing2: {
          url: "https://op.example/api/mcp",
          headers: { Authorization: "Bearer opk_abc" },
        },
      },
    });
  });

  it("strips trailing slashes from the origin", () => {
    const parsed = JSON.parse(buildMcpConfigSnippet("http://localhost:3000///", MCP_TOKEN_PLACEHOLDER));
    expect(parsed.mcpServers.openpairing2.url).toBe("http://localhost:3000/api/mcp");
    expect(parsed.mcpServers.openpairing2.headers.Authorization).toBe("Bearer <token>");
  });

  it("falls back to a relative URL during SSR (empty origin)", () => {
    const parsed = JSON.parse(buildMcpConfigSnippet("", "x"));
    expect(parsed.mcpServers.openpairing2.url).toBe("/api/mcp");
  });
});

describe("formatTokenDate", () => {
  it("returns null for absent or invalid timestamps", () => {
    expect(formatTokenDate(null, "en")).toBeNull();
    expect(formatTokenDate("not a date", "en")).toBeNull();
  });

  it("formats with the given locale", () => {
    const en = formatTokenDate("2026-03-15T12:00:00.000Z", "en");
    const de = formatTokenDate("2026-03-15T12:00:00.000Z", "de");
    expect(en).toMatch(/2026/);
    expect(de).toMatch(/2026/);
    expect(en).not.toBe(de);
  });
});

describe("expiry option round-trip", () => {
  it("round-trips every preset offered by the form", () => {
    for (const days of API_TOKEN_EXPIRY_PRESETS) {
      expect(parseExpiryOptionValue(expiryOptionValue(days))).toBe(days);
    }
  });

  it("uses 'never' for null and treats garbage as never", () => {
    expect(expiryOptionValue(null)).toBe("never");
    expect(parseExpiryOptionValue("abc")).toBeNull();
    expect(parseExpiryOptionValue("0")).toBeNull();
  });
});
