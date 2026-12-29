/**
 * Print the MCP tool registry as markdown tables grouped by ToolGroup
 * (name, tier, profile, REST mapping, one-line description).
 *
 * ── Usage ─────────────────────────────────────────────────────────────────
 *   npx tsx scripts/mcp-tool-table.ts           # print to stdout
 *   npx tsx scripts/mcp-tool-table.ts --write   # rewrite the marked block in docs/mcp-endpoint.md
 *
 * src/lib/mcp/__tests__/docs-sync.test.ts fails when the committed block is
 * stale; run with --write after adding, renaming or re-tiering a tool.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ALL_TOOLS } from "../src/lib/mcp/registry";
import { renderToolTable, replaceToolTable } from "../src/lib/mcp/tool-table";

const DOC = resolve(__dirname, "..", "docs", "mcp-endpoint.md");

if (process.argv.includes("--write")) {
  const before = readFileSync(DOC, "utf8");
  const after = replaceToolTable(before, ALL_TOOLS);
  if (after === before) {
    console.log(`${DOC}: tool table already up to date (${ALL_TOOLS.length} tools).`);
  } else {
    writeFileSync(DOC, after);
    console.log(`${DOC}: tool table rewritten (${ALL_TOOLS.length} tools).`);
  }
} else {
  console.log(renderToolTable(ALL_TOOLS));
}
// The registry pulls in modules that open a Prisma pool lazily; exit explicitly.
process.exit(0);
