import { describe, it, expect, vi } from "vitest";
import { checkDwzExport, dwzExportUrl } from "../dwz-export-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Export DWZ check (FINDING-36)", () => {
  it("asks the export route with ?check=1 before the download", async () => {
    const fetchImpl = vi.fn(async () => json({ ok: false, title: "Missing", issues: ["Birth year missing for: A"] }));
    const res = await checkDwzExport("t1", fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/t1/export/dwz?check=1", {
      headers: { Accept: "application/json" },
    });
    expect(res.ok && res.data).toEqual({ ok: false, title: "Missing", issues: ["Birth year missing for: A"] });
    expect(dwzExportUrl("t1")).toBe("/api/tournaments/t1/export/dwz");
  });

  it("a refused check (e.g. a test copy) is an error result, not a download", async () => {
    const res = await checkDwzExport("t1", vi.fn(async () => json({ error: "Test copy" }, 409)));
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toBe("Test copy");
  });
});
