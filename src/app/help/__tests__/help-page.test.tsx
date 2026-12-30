import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

import { HELP_AUDIENCES, HELP_PATHS, helpGroup, movedHelpAnchors } from "../audiences";
import { contentDe, contentEn } from "../content";
import { HelpPage } from "../help-page";
import { renderHelp } from "../help-route";
import { searchHelp } from "../search";

vi.setConfig({ testTimeout: 20000 });

const labels = { search: "Search", noResults: "Nothing found" };
const render = (audience: (typeof HELP_AUDIENCES)[number], query?: string) =>
  renderToStaticMarkup(
    <HelpPage content={contentEn} origin="https://openpairing.org" audience={audience} query={query} labels={labels} />,
  );

describe("help pages", () => {
  it.each(HELP_AUDIENCES)("%s: its own sections with their anchors, links to the other pages", (audience) => {
    const html = render(audience);
    for (const other of HELP_AUDIENCES) {
      expect(html).toContain(`href="${HELP_PATHS[other]}"`);
      const shown = helpGroup(contentEn, other).sections.every((s) => html.includes(`<div id="${s.id}"`));
      expect(shown, other).toBe(other === audience);
    }
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("knows the new page of every section that left /help", () => {
    const moved = movedHelpAnchors(contentEn);
    expect(moved.mcp).toBe("/help/dev");
    expect(contentEn.playerSection.filter((s) => s.id in moved)).toEqual([]);
    expect(Object.keys(moved)).toHaveLength(
      contentEn.arbiterSection.length + contentEn.adminSection.length + contentEn.developerSection.length,
    );
  });

  it("points the MCP snippets at the public server, not at this environment", async () => {
    const el = (await renderHelp("developer")) as React.ReactElement<{ origin: string }>;
    expect(el.props.origin).toBe("https://openpairing.org");
  });
});

describe("help search", () => {
  it("finds entries of all four pages, without regard to case and accents", () => {
    const groups = searchHelp(contentDe, "ubersicht");
    expect(groups.length).toBeGreaterThan(1);
    const texts = groups.flatMap((g) => g.sections.flatMap((s) => s.items.map((i) => `${s.title} ${i.title} ${i.content}`)));
    expect(texts.every((t) => /übersicht/i.test(t))).toBe(true);
  });

  it("wants every word", () => {
    const one = searchHelp(contentEn, "bye").flatMap((g) => g.sections.flatMap((s) => s.items)).length;
    const two = searchHelp(contentEn, "bye portal").flatMap((g) => g.sections.flatMap((s) => s.items)).length;
    expect(two).toBeGreaterThan(0);
    expect(two).toBeLessThan(one);
  });

  it("says so when nothing matches, and shows the page for an empty search", () => {
    expect(render("player", "zzzzqqq")).toContain("Nothing found");
    expect(searchHelp(contentEn, "  ")).toEqual([]);
    expect(render("player", "  ")).toContain(contentEn.tocTitle);
  });
});
