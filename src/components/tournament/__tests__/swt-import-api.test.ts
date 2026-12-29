/**
 * The request of the "Import SWT" dialog (swt-import-api.ts): a multipart POST
 * to /api/tournaments/swt-import whose `file` part is the binary `.SWT` file
 * itself, never its text (docs/plans/swt-import.md, Phase 4).
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SWT_TEAM_COUNT_OFFSET,
  buildSwtImportForm,
  importSwtFile,
  swtFileIsTeam,
  teamTypeOverride,
} from "../swt-import-api";
import { OFF } from "@/lib/parsers/swt/decode";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Bytes that are not valid UTF-8: a text read would replace them. */
const BINARY = new Uint8Array([0x00, 0xff, 0xfe, 0x80, 0x8a, 0x9a, 0x0d, 0x0a]);
const swtFile = () => new File([BINARY], "Turnier.SWT", { type: "application/octet-stream" });

describe("buildSwtImportForm", () => {
  it("sends the file as the File itself, with the rating flags as strings", async () => {
    const file = swtFile();
    const fd = buildSwtImportForm({ file, ratedFide: true, ratedNational: false, typeOverride: "" });
    const sent = fd.get("file");
    expect(sent).toBeInstanceOf(File);
    expect((sent as File).name).toBe("Turnier.SWT");
    expect(new Uint8Array(await (sent as File).arrayBuffer())).toEqual(BINARY);
    expect(fd.get("ratedFide")).toBe("true");
    expect(fd.get("ratedNational")).toBe("false");
  });

  it("omits typeOverride while the type comes from the file", () => {
    const fd = buildSwtImportForm({ file: swtFile(), ratedFide: false, ratedNational: false, typeOverride: "" });
    expect(fd.has("typeOverride")).toBe(false);
    const names: string[] = [];
    fd.forEach((_value, name) => names.push(name));
    expect(names.sort()).toEqual(["file", "ratedFide", "ratedNational"]);
  });

  it.each(["SWISS", "ROUND_ROBIN"] as const)("sends an explicit typeOverride %s", (type) => {
    const fd = buildSwtImportForm({ file: swtFile(), ratedFide: false, ratedNational: true, typeOverride: type });
    expect(fd.get("typeOverride")).toBe(type);
    expect(fd.get("ratedNational")).toBe("true");
  });
});

describe("importSwtFile", () => {
  it("POSTs the form to /api/tournaments/swt-import without a JSON Content-Type", async () => {
    const fetchImpl = vi.fn(async () =>
      json({ id: "t1", publicSlug: "t1-slug", warnings: [{ code: "W", message: "m" }] }, 201),
    );
    const res = await importSwtFile(
      { file: swtFile(), ratedFide: false, ratedNational: false, typeOverride: "ROUND_ROBIN" },
      fetchImpl,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/tournaments/swt-import");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.headers).toBeUndefined();
    expect((init.body as FormData).get("typeOverride")).toBe("ROUND_ROBIN");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.id).toBe("t1");
      expect(res.data.warnings).toHaveLength(1);
    }
  });

  it("an unreadable file comes back as the route's 400 with its error and details", async () => {
    const fetchImpl = vi.fn(async () =>
      json(
        {
          error: "Not a readable SwissChess .SWT file",
          details: { code: "SIZE_MISMATCH", message: "size does not match" },
        },
        400,
      ),
    );
    const res = await importSwtFile(
      { file: swtFile(), ratedFide: false, ratedNational: false, typeOverride: "" },
      fetchImpl,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.error).toBe("Not a readable SwissChess .SWT file");
      expect(res.details).toEqual({ code: "SIZE_MISMATCH", message: "size does not match" });
    }
  });

  it("a non-JSON error body (a proxy's 413 page) is read leniently", async () => {
    const fetchImpl = vi.fn(async () => new Response("<html>413</html>", { status: 413 }));
    const res = await importSwtFile(
      { file: swtFile(), ratedFide: false, ratedNational: false, typeOverride: "" },
      fetchImpl,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(413);
      expect(res.error).toBeUndefined();
    }
  });
});

describe("type override of a team file (the route refuses one across the individual / team line)", () => {
  const FIXTURES = join(__dirname, "..", "..", "..", "lib", "parsers", "swt", "__tests__", "fixtures", "real", "swisschess");
  const fixture = (name: string) => new File([readFileSync(join(FIXTURES, name))], name);

  it("reads the decoder's team-count offset", () => {
    expect(SWT_TEAM_COUNT_OFFSET).toBe(OFF.teams);
  });

  it("tells a team file from an individual one by the header's team count", async () => {
    expect(await swtFileIsTeam(fixture("wvmm-u10.swt"))).toBe(true);
    expect(await swtFileIsTeam(fixture("wjpt-u10.swt"))).toBe(false);
    // Too short to hold the header: individual (the import explains the refusal).
    expect(await swtFileIsTeam(swtFile())).toBe(false);
  });

  it("maps Swiss / Round robin to the team types for a team file only", () => {
    expect(teamTypeOverride("", true)).toBe("");
    expect(teamTypeOverride("SWISS", true)).toBe("SWISS_TEAM");
    expect(teamTypeOverride("ROUND_ROBIN", true)).toBe("RR_TEAM");
    expect(teamTypeOverride("SWISS", false)).toBe("SWISS");
    expect(teamTypeOverride("ROUND_ROBIN", false)).toBe("ROUND_ROBIN");
  });

  it("importSwtFile sends RR_TEAM for 'Round robin' on a team file", async () => {
    const fetchImpl = vi.fn(async () => json({ id: "t1" }, 201));
    await importSwtFile(
      { file: fixture("wvmm-u10.swt"), ratedFide: false, ratedNational: false, typeOverride: "ROUND_ROBIN" },
      fetchImpl,
    );
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.body as FormData).get("typeOverride")).toBe("RR_TEAM");
  });
});
