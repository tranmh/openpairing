// Markdown rendering of the tool registry for docs/mcp-endpoint.md.
// Used by scripts/mcp-tool-table.ts (prints / rewrites the doc block) and by
// __tests__/docs-sync.test.ts (fails when the committed block is stale).

import type { ToolDefinition, ToolGroup } from "./types";

export const TOOL_TABLE_START = "<!-- mcp-tool-table:start -->";
export const TOOL_TABLE_END = "<!-- mcp-tool-table:end -->";

/** Group order and headings in the doc. */
export const TOOL_GROUP_TITLES: Readonly<Record<ToolGroup, string>> = {
  public: "Public (no token)",
  me: "Me (any token)",
  tournaments: "Tournaments",
  players: "Players",
  rounds: "Rounds, pairings, results, standings",
  teams: "Teams",
  stages: "Stages, subgroups, WAM groups",
  settings: "Settings",
  operations: "Operations",
  exports: "Exports and backups",
  broadcast: "Broadcast",
  images: "Images",
  events: "Events",
  rating_lists: "Rating lists",
  admin: "Admin",
  escape_hatch: "Escape hatch",
};

const PATH_SHORTHANDS: Array<[string, string]> = [
  ["/api/tournaments/{id}/rounds/{roundNumber}", "R"],
  ["/api/tournaments/{id}", "T"],
  ["/api/public/tournaments/{slugOrId}", "P"],
];

function shortPath(path: string): string {
  for (const [prefix, short] of PATH_SHORTHANDS) {
    if (path === prefix) return short;
    if (path.startsWith(prefix + "/")) return short + path.slice(prefix.length);
  }
  return path;
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

/** First sentence of a tool description, capped at 160 chars. */
export function oneLine(description: string): string {
  const flat = description.replace(/\s+/g, " ").trim();
  const match = /^(.+?[.!?])(\s|$)/.exec(flat);
  const sentence = match ? match[1] : flat;
  return sentence.length > 160 ? sentence.slice(0, 159).trimEnd() + "…" : sentence;
}

function restCell(tool: ToolDefinition): string {
  if (tool.rest.length === 0) return tool.name === "call_api" ? "any catalogue route" : "(direct)";
  return tool.rest.map((r) => `\`${r.method} ${shortPath(r.path)}\``).join("<br>");
}

/** The generated block (markers excluded): one table per group, in TOOL_GROUP_TITLES order. */
export function renderToolTable(tools: readonly ToolDefinition[]): string {
  const out: string[] = [
    "Path shorthand: `T` = `/api/tournaments/{id}`, `R` = `T/rounds/{roundNumber}`, `P` = `/api/public/tournaments/{slugOrId}`. " +
      "Profile is the smallest profile that lists the tool (lean ⊂ core ⊂ full).",
  ];
  for (const [group, title] of Object.entries(TOOL_GROUP_TITLES) as [ToolGroup, string][]) {
    const rows = tools.filter((t) => t.group === group);
    if (rows.length === 0) continue;
    out.push("", `#### ${title} (${rows.length})`, "", "| Tool | Tier | Profile | REST | Description |", "|---|---|---|---|---|");
    for (const t of rows) {
      out.push(`| \`${t.name}\` | ${t.tier} | ${t.profile} | ${restCell(t)} | ${cell(oneLine(t.description))} |`);
    }
  }
  return out.join("\n");
}

/** Replace the marked block in `doc` with a freshly rendered table. Throws when the markers are missing. */
export function replaceToolTable(doc: string, tools: readonly ToolDefinition[]): string {
  const start = doc.indexOf(TOOL_TABLE_START);
  const end = doc.indexOf(TOOL_TABLE_END);
  if (start < 0 || end < start) {
    throw new Error(`Doc is missing the ${TOOL_TABLE_START} … ${TOOL_TABLE_END} markers`);
  }
  return (
    doc.slice(0, start + TOOL_TABLE_START.length) +
    "\n" +
    renderToolTable(tools) +
    "\n" +
    doc.slice(end)
  );
}
