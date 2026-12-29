/**
 * The requests and the note filter of "Export SWT" (swt-export-api.ts,
 * swt-export-logic.ts; docs/plans/swt-team-and-export.md, Phase 5).
 */
import { describe, it, expect, vi } from "vitest";
import { checkSwtExport, swtExportCheckUrl, swtExportUrl } from "../swt-export-api";
import { SWT_DISPLAYED_NOTE_CODES, displayedSwtNotes } from "../swt-export-logic";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("swtExportUrl / swtExportCheckUrl", () => {
  it("is the export route, with stageId and group as query parameters when given", () => {
    expect(swtExportUrl({ tournamentId: "t1" })).toBe("/api/tournaments/t1/export/swt");
    expect(swtExportUrl({ tournamentId: "t1", stageId: "s1" })).toBe("/api/tournaments/t1/export/swt?stageId=s1");
    expect(swtExportUrl({ tournamentId: "t1", group: "A 1" })).toBe("/api/tournaments/t1/export/swt?group=A+1");
    expect(swtExportUrl({ tournamentId: "t1", stageId: "s1", group: "B" })).toBe(
      "/api/tournaments/t1/export/swt?stageId=s1&group=B",
    );
  });

  it("the check URL is the download URL plus check=1", () => {
    expect(swtExportCheckUrl({ tournamentId: "t1" })).toBe("/api/tournaments/t1/export/swt?check=1");
    expect(swtExportCheckUrl({ tournamentId: "t1", stageId: "s1" })).toBe(
      "/api/tournaments/t1/export/swt?stageId=s1&check=1",
    );
  });
});

describe("checkSwtExport", () => {
  it("asks the export route with ?check=1 for JSON and answers its files", async () => {
    const body = {
      files: [{ fileName: "x.swt", notes: [{ code: "UNPROVEN_FIELDS", message: "m" }] }],
    };
    const fetchImpl = vi.fn(async () => json(body));
    const res = await checkSwtExport({ tournamentId: "t1", stageId: "s1" }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/t1/export/swt?stageId=s1&check=1", {
      headers: { Accept: "application/json" },
    });
    expect(res.ok && res.data).toEqual(body);
  });

  it("a refused check (a knockout tournament: plain-text 400) carries the server's text as the error", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("SwissChess .SWT export is only available for …\n", {
          status: 400,
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
        }),
    );
    const res = await checkSwtExport({ tournamentId: "t1" }, fetchImpl);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.status).toBe(400);
    expect(!res.ok && res.error).toBe("SwissChess .SWT export is only available for …");
  });

  it("an empty or over-long text body: no error / a capped one", async () => {
    const empty = await checkSwtExport({ tournamentId: "t1" }, vi.fn(async () => new Response("", { status: 502 })));
    expect(!empty.ok && empty.error).toBeUndefined();
    const long = await checkSwtExport(
      { tournamentId: "t1" },
      vi.fn(async () => new Response("x".repeat(2000), { status: 400 })),
    );
    expect(!long.ok && long.error).toHaveLength(500);
  });

  it("a JSON error body carries the server's message", async () => {
    const res = await checkSwtExport({ tournamentId: "t1" }, vi.fn(async () => json({ error: "Stage required" }, 400)));
    expect(!res.ok && res.error).toBe("Stage required");
  });
});

describe("displayedSwtNotes", () => {
  it("never shows the always-present UNPROVEN_FIELDS note (the experimental notice stands for it)", () => {
    expect(SWT_DISPLAYED_NOTE_CODES).not.toContain("UNPROVEN_FIELDS");
    expect(displayedSwtNotes([{ code: "UNPROVEN_FIELDS", message: "bytes" }])).toEqual([]);
  });

  it("groups the arbiter-relevant notes by code, in display order", () => {
    expect(
      displayedSwtNotes([
        { code: "INFERRED_ENCODING", message: "bye in round 3" },
        { code: "NOT_REPRESENTABLE", message: "sex D" },
        { code: "TEXT_TRUNCATED", message: "title" },
        { code: "NOT_REPRESENTABLE", message: "member number" },
        { code: "UNPROVEN_FIELDS", message: "bytes" },
      ]),
    ).toEqual([
      { code: "TEXT_TRUNCATED", messages: ["title"] },
      { code: "NOT_REPRESENTABLE", messages: ["sex D", "member number"] },
      { code: "INFERRED_ENCODING", messages: ["bye in round 3"] },
    ]);
  });
});
