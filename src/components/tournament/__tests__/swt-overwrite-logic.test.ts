import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { acksOf, EVIDENCE_MATCH_KEYS, evidenceMatches, lastUpdatedLabel, refusalOf, reportLines } from "../swt-overwrite-logic";
import type { KeptPlayer, OverwriteReport } from "@/lib/ingest/overwrite-plan";

const block = (over: Record<string, unknown>) => ({
  code: "X",
  reason: "why",
  consequence: null,
  overridable: false,
  ack: null,
  workarounds: [],
  ...over,
});

describe("refusalOf", () => {
  it("reads the explained 400 of an unreadable file", () => {
    const r = refusalOf(
      { error: "Not a readable file", code: "BAD_COLOUR", reason: "Round 1: …", where: "Round 1 · board 2", expected: "The .SWT", whatToDo: "Open it" },
      "fallback",
    );
    expect(r).toMatchObject({ error: "Not a readable file", reason: "Round 1: …", where: "Round 1 · board 2", expected: "The .SWT", whatToDo: "Open it", rows: [] });
  });

  it("reads the class-ii 409 of a mapping with its rows, further refusals and workarounds", () => {
    const r = refusalOf(
      {
        error: "not updated",
        block: block({ code: "SWT_OVERWRITE_AMBIGUOUS", reason: "cannot match", workarounds: [{ id: "importSwtAsNewTournament", kind: "action", label: "l" }] }),
        rows: ["A (file, no. 1)", "A (here, no. 2)"],
        expected: "each once",
        whatToDo: "add ids",
        refusals: [{ detail: "first", rows: [] }, { detail: "second", rows: ["B"] }],
      },
      "fallback",
    );
    expect(r).toMatchObject({ reason: "cannot match", rows: ["A (file, no. 1)", "A (here, no. 2)"], more: [{ detail: "second", rows: ["B"] }] });
    expect(r!.workarounds.map((w) => w.id)).toEqual(["importSwtAsNewTournament"]);
  });

  it("is null for a class-i block (the block dialog asks) and for a plain error", () => {
    expect(refusalOf({ error: "e", block: block({ overridable: true, ack: "SWT_OVERWRITE" }) }, "f")).toBeNull();
    expect(refusalOf({ error: "File too large" }, "f")).toBeNull();
    expect(refusalOf(null, "f")).toBeNull();
  });
});

describe("acksOf", () => {
  it("acknowledges every listed confirmation once", () => {
    expect(
      acksOf([
        block({ overridable: true, ack: "SWT_OVERWRITE" }),
        block({ overridable: true, ack: "SWT_OVERWRITE" }),
        block({ overridable: true, ack: "SWT_OVERWRITE_FILE_BEHIND" }),
        block({}),
      ] as never),
    ).toEqual(["SWT_OVERWRITE", "SWT_OVERWRITE_FILE_BEHIND"]);
  });
});

describe("reportLines", () => {
  it("keeps 'kept', drops zero lines, lists removals before additions", () => {
    const report = {
      counts: { kept: 10, keptChanged: 2, added: 1, removed: 3, withdrawn: 0, reinstated: 0, roundsAdded: 1, roundsRemoved: 0, roundsChanged: 0 },
    } as OverwriteReport;
    expect(reportLines(report).map((l) => l.key)).toEqual(["kept", "removed", "added", "roundsAdded"]);
  });
});

describe("evidenceMatches", () => {
  const kept = (id: string, matchedBy: KeptPlayer["matchedBy"]): KeptPlayer => ({ id, pairingNumber: 1, name: id, matchedBy, changes: [] });

  it("lists the players recognised without an id or birth date (same name told apart, renamed), in file order", () => {
    const report = {
      players: {
        kept: [
          kept("a", "fideId"),
          kept("b", "nameFields"),
          kept("c", "name"),
          kept("d", "nameGames"),
          kept("e", "nameOrder"),
          kept("f", "nameBirth"),
          kept("g", "games"),
        ],
      },
    } as OverwriteReport;
    expect(evidenceMatches(report).map((k) => k.id)).toEqual(["b", "d", "e", "g"]);
  });

  it("every evidence key has its sentence (no raw key on screen)", () => {
    const en = JSON.parse(readFileSync(join(process.cwd(), "messages", "en.json"), "utf-8"));
    const de = JSON.parse(readFileSync(join(process.cwd(), "messages", "de.json"), "utf-8"));
    for (const key of EVIDENCE_MATCH_KEYS) {
      expect(en.swtOverwrite.matchedBy[key], key).toContain("{name}");
      expect(de.swtOverwrite.matchedBy[key], key).toContain("{name}");
    }
    expect(en.swtOverwrite.evidenceNames).toBeTruthy();
  });
});

describe("lastUpdatedLabel", () => {
  it("formats an ISO time, null otherwise", () => {
    expect(lastUpdatedLabel(null, "de")).toBeNull();
    expect(lastUpdatedLabel("garbage", "de")).toBeNull();
    expect(lastUpdatedLabel("2026-12-19T09:30:00.000Z", "de")).toMatch(/19\.12\.2026/);
  });
});
