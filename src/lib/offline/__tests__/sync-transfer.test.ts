/**
 * Wire pieces of Phase 3b: the gzip request body of the sync routes
 * (`readSyncBody`), the rating-list stream format, and the local rule
 * classifier of the binary (`localRuleFor`).
 */
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { localRuleFor } from "../checkout-guard";
import { listUpdateState, type LocalListRecord } from "../binary-rating-lists";
import {
  classifyLine,
  entryLine,
  footerLine,
  headerLine,
  parseEntryLine,
  readLines,
  SegmentHash,
  type RemoteListInfo,
} from "../rating-list-transfer";
import { gunzipCapped, readSyncBody, SyncBodyTooLargeError } from "../sync-requests";

const req = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/x", { method: "POST", body, headers: { "content-type": "application/json", ...headers }, duplex: "half" } as RequestInit);

describe("readSyncBody", () => {
  it("reads plain JSON and gzip-encoded JSON alike", async () => {
    const value = { a: "x".repeat(1000), n: 1 };
    expect(await readSyncBody(req(JSON.stringify(value)))).toEqual(value);
    expect(await readSyncBody(req(gzipSync(JSON.stringify(value)), { "content-encoding": "gzip" }))).toEqual(value);
  });

  it("caps the INFLATED size (a gzip bomb is refused)", async () => {
    const bomb = gzipSync(JSON.stringify({ a: "0".repeat(2_000_000) }));
    expect(bomb.length).toBeLessThan(10_000);
    await expect(readSyncBody(req(bomb, { "content-encoding": "gzip" }), 100_000)).rejects.toBeInstanceOf(SyncBodyTooLargeError);
    await expect(gunzipCapped(bomb, 1000)).rejects.toBeInstanceOf(SyncBodyTooLargeError);
  });

  it("refuses broken gzip and an unknown encoding as a bad request", async () => {
    await expect(readSyncBody(req("not gzip", { "content-encoding": "gzip" }))).rejects.toBeInstanceOf(SyntaxError);
    await expect(readSyncBody(req("{}", { "content-encoding": "br" }))).rejects.toBeInstanceOf(SyntaxError);
  });
});

const LIST: RemoteListInfo = {
  id: "l".repeat(25),
  type: "DWZ",
  validityPeriod: "2026-12",
  importedAt: "2026-12-01T00:00:00.000Z",
  entryCount: 2,
  contentHash: "abc",
  approxBytes: 900,
};

const row = (id: string, name: string) => ({
  id,
  name,
  title: null,
  rating: 1800,
  fideId: null,
  nationalId: "C0101-1",
  birthDate: "1990",
  federation: "GER",
  sex: "M",
  club: "SC Ü",
  kFactor: null,
  pkz: "123",
  dwzIndex: 42,
  membershipActive: true,
});

function streamOf(lines: string[], chunk = 7): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(lines.map((l) => `${l}\n`).join(""));
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, i + chunk));
      i += chunk;
    },
  });
}

describe("rating-list stream format", () => {
  it("round-trips header, entries (multi-byte across chunk borders) and a verified footer", async () => {
    const entries = [entryLine(row("e1", "Müller, Jörg")), entryLine(row("e2", "Łukasz, 李"))];
    const hash = new SegmentHash();
    entries.forEach((l) => hash.add(l));
    const lines = [headerLine(LIST, null), ...entries, footerLine(2, "e2", hash.hex())];
    const seen: string[] = [];
    for await (const l of readLines(streamOf(lines))) seen.push(l);
    expect(seen).toEqual(lines);

    const header = classifyLine(seen[0]);
    expect(header).toEqual({ kind: "header", list: LIST, after: null });
    const check = new SegmentHash();
    const parsed = seen.slice(1, 3).map((l) => {
      expect(classifyLine(l).kind).toBe("entry");
      check.add(l);
      return parseEntryLine(l, "local-list");
    });
    expect(parsed[0]).toEqual({ id: "e1", entry: { ratingListId: "local-list", ...row("e1", "Müller, Jörg"), id: undefined } });
    const footer = classifyLine(seen[3]);
    expect(footer).toMatchObject({ kind: "end", count: 2, last: "e2", sha256: check.hex() });
  });

  it("refuses a malformed entry, header or footer", () => {
    expect(() => parseEntryLine('["e1","x"]', "l")).toThrow();
    expect(() => parseEntryLine('["e1",1,null,1800,null,null,null,null,null,null,null,null,null,null]', "l")).toThrow();
    expect(() => classifyLine('{"t":"h","format":2,"list":{},"after":null}')).toThrow();
    expect(() => classifyLine('{"t":"end","count":1,"last":null,"sha256":"short"}')).toThrow();
  });

  it("a changed line changes the hash", () => {
    const a = new SegmentHash();
    a.add(entryLine(row("e1", "A")));
    const b = new SegmentHash();
    b.add(entryLine(row("e1", "B")));
    expect(a.hex()).not.toBe(b.hex());
  });
});

describe("listUpdateState", () => {
  const rec = (patch: Partial<LocalListRecord>): LocalListRecord => ({
    remoteId: LIST.id,
    localId: "loc",
    staging: null,
    type: "DWZ",
    validityPeriod: "2026-12",
    importedAt: LIST.importedAt,
    contentHash: "abc",
    entryCount: 2,
    baseUrl: "https://x",
    downloadedAt: "2026-12-02T00:00:00.000Z",
    ...patch,
  });
  it("current / update available / not downloaded", () => {
    expect(listUpdateState(LIST, {})).toBe("not-downloaded");
    expect(listUpdateState(LIST, { [LIST.id]: rec({}) })).toBe("current");
    expect(listUpdateState(LIST, { [LIST.id]: rec({ contentHash: "old" }) })).toBe("update-available");
    expect(listUpdateState(LIST, { other: rec({ remoteId: "other" }) })).toBe("update-available");
    expect(listUpdateState(LIST, { [LIST.id]: rec({ localId: null, staging: "s" }) })).toBe("not-downloaded");
    expect(listUpdateState({ ...LIST, type: "FIDE_STANDARD" }, { other: rec({ remoteId: "other" }) })).toBe("not-downloaded");
  });
});

describe("localRuleFor (the binary's local rules, A.7)", () => {
  const T = "t".repeat(25);
  const S = "s".repeat(25);
  it.each([
    ["DELETE", `/api/tournaments/${T}`, { kind: "delete" }],
    ["POST", `/api/tournaments/${T}/restore`, { kind: "restore" }],
    ["POST", `/api/tournaments/${T}/backups/b1`, { kind: "restore" }],
    ["PUT", `/api/tournaments/${T}/event`, { kind: "event" }],
    ["POST", `/api/tournaments/${S}/players/move`, { kind: "move", sourceId: S }],
  ])("%s %s", (method, path, rule) => expect(localRuleFor(method, path, T)).toEqual(rule));

  it.each([
    ["GET", `/api/tournaments/${T}`],
    ["PUT", `/api/tournaments/${T}`],
    ["DELETE", `/api/tournaments/${T}/backups/b1`],
    ["POST", `/api/tournaments/${T}/players/move`],
    ["DELETE", `/api/tournaments/${S}`],
    ["POST", "/api/events/x"],
    [null, `/api/tournaments/${T}`],
    ["DELETE", null],
  ])("no rule for %s %s", (method, path) => expect(localRuleFor(method, path, T)).toBeNull());
});
