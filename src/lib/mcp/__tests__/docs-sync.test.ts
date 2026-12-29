import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/lib/db", () => ({ db: {} }));

import { ALL_TOOLS } from "../registry";
import { TOOL_TABLE_END, TOOL_TABLE_START, oneLine, renderToolTable, replaceToolTable } from "../tool-table";

const DOC_PATH = resolve(__dirname, "../../../../docs/mcp-endpoint.md");
const doc = readFileSync(DOC_PATH, "utf8");

describe("docs/mcp-endpoint.md stays in sync with the registry", () => {
  it("mentions every registered tool name", () => {
    const missing = ALL_TOOLS.map((t) => t.name).filter((name) => !doc.includes(`\`${name}\``));
    expect(missing, "run: npx tsx scripts/mcp-tool-table.ts --write").toEqual([]);
  });

  it("carries the current generated tool table", () => {
    expect(doc).toContain(TOOL_TABLE_START);
    expect(doc).toContain(TOOL_TABLE_END);
    expect(replaceToolTable(doc, ALL_TOOLS) === doc, "run: npx tsx scripts/mcp-tool-table.ts --write").toBe(true);
  });
});

describe("tool-table rendering", () => {
  it("lists every tool exactly once, grouped", () => {
    const table = renderToolTable(ALL_TOOLS);
    for (const t of ALL_TOOLS) {
      expect(table.split(`| \`${t.name}\` |`).length - 1, t.name).toBe(1);
    }
    expect(table).toContain("#### Tournaments");
    expect(table).toContain("`GET T`");
  });

  it("takes the first sentence and escapes pipes", () => {
    expect(oneLine("One. Two.")).toBe("One.");
    expect(oneLine("x".repeat(200)).length).toBe(160);
  });

  it("refuses a doc without markers", () => {
    expect(() => replaceToolTable("no markers", ALL_TOOLS)).toThrow(/markers/);
  });
});
