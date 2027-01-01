import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Registry imports pull the Prisma singleton; the counts below need no DB.
vi.mock("@/lib/db", () => ({ db: {} }));

import { HelpPage } from "../help-page";
import { contentDe, contentEn, resolveHelpCode, type HelpContent } from "../content";
import { allHelpContent } from "../resolve-content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "../mcp-snippets";
import { selectTools } from "@/lib/mcp/registry";

// content.ts is large; cold transform under the parallel suite can be slow.
vi.setConfig({ testTimeout: 20000 });

const ORIGIN = "https://openpairing.org";

function mcpSection(content: HelpContent) {
  return content.developerSection.find((s) => s.id === "mcp");
}

function decode(html: string): string {
  return html
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Text of every rendered help code block, in document order. */
function codeBlocks(html: string): string[] {
  return [...html.matchAll(/<pre data-testid="help-code"[^>]*>([\s\S]*?)<\/pre>/g)].map((m) =>
    decode(m[1]),
  );
}

describe("help #mcp section", () => {
  it("exists with id 'mcp' in every locale's developer group", () => {
    for (const [locale, content] of Object.entries(allHelpContent)) {
      const section = mcpSection(content);
      expect(section, locale).toBeDefined();
    }
  });

  it("offers anonymous, Claude Code, stdio and token snippets", () => {
    const codes = mcpSection(contentEn)!.items.map((i) => i.code);
    expect(codes).toEqual([
      MCP_SNIPPETS.endpoint,
      MCP_SNIPPETS.httpConfig,
      MCP_SNIPPETS.claudeCode,
      MCP_SNIPPETS.stdioConfig,
      MCP_SNIPPETS.httpConfigToken,
      MCP_SNIPPETS.claudeCodeToken,
    ]);
  });

  it("links the token item to /account/tokens in every locale", () => {
    for (const [locale, content] of Object.entries(allHelpContent)) {
      const links = mcpSection(content)!.items.flatMap((i) => (i.href ? [i.href] : []));
      expect(links.map((l) => l.url), locale).toEqual([API_TOKENS_URL]);
      expect(links[0].label.trim(), locale).not.toBe("");
    }
  });

  it("states the tool-profile sizes the registry actually serves", () => {
    const counts = {
      lean: selectTools("lean").length,
      core: selectTools("core").length,
      full: selectTools("full").length,
    };
    for (const [locale, content] of Object.entries(allHelpContent)) {
      const text = mcpSection(content)!.items.map((i) => i.content).join("\n");
      for (const [profile, n] of Object.entries(counts)) {
        expect(text, `${locale}: profile ${profile}`).toContain(profile);
        expect(text, `${locale}: ${profile} has ${n} tools`).toMatch(new RegExp(`\\b${n}\\b`));
      }
    }
  });
});

describe("resolveHelpCode", () => {
  it("replaces every {origin} and drops a trailing slash", () => {
    expect(resolveHelpCode("{origin}/a {origin}/b", "https://x.test/")).toBe(
      "https://x.test/a https://x.test/b",
    );
  });

  it("leaves snippets without the placeholder untouched", () => {
    expect(resolveHelpCode("npm test", ORIGIN)).toBe("npm test");
  });
});

describe("HelpPage renders the #mcp snippets", () => {
  for (const [name, content] of [
    ["en", contentEn],
    ["de", contentDe],
  ] as const) {
    describe(name, () => {
      const html = renderToStaticMarkup(<HelpPage content={content} origin={ORIGIN} audience="developer" labels={{ search: "Search", noResults: "Nothing" }} />);
      const blocks = codeBlocks(html);

      it("renders the section anchor and one code block per snippet item", () => {
        expect(html).toContain('id="mcp"');
        expect(blocks).toHaveLength(mcpSection(content)!.items.filter((i) => i.code).length);
      });

      it("substitutes the server origin server-side", () => {
        expect(html).not.toContain("{origin}");
        expect(blocks[0]).toBe(`${ORIGIN}/api/mcp`);
        expect(blocks[2]).toBe(`claude mcp add --transport http openpairing2 ${ORIGIN}/api/mcp`);
        expect(blocks[5]).toBe(
          `claude mcp add --transport http openpairing2 ${ORIGIN}/api/mcp --header "Authorization: Bearer opk_…"`,
        );
      });

      it("renders JSON snippets that parse to the documented client configs", () => {
        const anon = JSON.parse(blocks[1]);
        expect(anon).toEqual({ mcpServers: { openpairing2: { url: `${ORIGIN}/api/mcp` } } });

        const stdio = JSON.parse(blocks[3]);
        expect(stdio).toEqual({
          mcpServers: {
            openpairing2: { command: "npx", args: ["-y", "mcp-remote", `${ORIGIN}/api/mcp`] },
          },
        });

        const token = JSON.parse(blocks[4]);
        expect(token).toEqual({
          mcpServers: {
            openpairing2: {
              url: `${ORIGIN}/api/mcp`,
              headers: { Authorization: "Bearer opk_…" },
            },
          },
        });
      });

      it("keeps code blocks LTR with a translated, per-snippet copy button", () => {
        // Stacked layout: LTR wrapper, copy button row first, then the block.
        expect(html).toMatch(/<div[^>]*dir="ltr"[^>]*><div[^>]*><button[\s\S]*?<\/button><\/div><pre data-testid="help-code"/);
        // Long lines wrap inside the card instead of scrolling (whole snippet readable).
        expect(html).toMatch(/<pre data-testid="help-code"[^>]*white-space:pre-wrap/);
        expect(html).toContain('aria-label="copyable.copyNamed"');
        expect(html).toContain("<span>copyable.copy</span>");
      });

      it("renders the /account/tokens link", () => {
        const label = mcpSection(content)!.items.find((i) => i.href)!.href!.label;
        expect(html).toContain(`href="/account/tokens"`);
        expect(decode(html)).toContain(`${label}</a>`);
      });
    });
  }

  it("renders no code block or link for items without them", () => {
    const withoutMcp: HelpContent = {
      ...contentEn,
      developerSection: contentEn.developerSection.filter((s) => s.id !== "mcp"),
    };
    const html = renderToStaticMarkup(<HelpPage content={withoutMcp} origin={ORIGIN} audience="developer" labels={{ search: "Search", noResults: "Nothing" }} />);
    expect(codeBlocks(html)).toEqual([]);
    expect(html).not.toContain('href="/account/tokens"');
  });
});
