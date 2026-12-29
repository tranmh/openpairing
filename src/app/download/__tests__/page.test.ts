import { afterEach, describe, expect, it, vi } from "vitest";
import { findElements, rendered, runPage } from "@/test/server-page";
import { DownloadPage } from "@/components/offline/download-page";
import { sampleManifest } from "@/lib/offline/downloads/__tests__/fixtures";

vi.mock("next/server", () => ({ connection: vi.fn(async () => undefined) }));
vi.mock("@/components/nav/navbar", () => ({ Navbar: () => null }));
const read = vi.fn();
vi.mock("@/lib/offline/downloads/read", () => ({ readDownloadManifest: () => read() }));

import DownloadRoute, { generateMetadata } from "../page";
import { connection } from "next/server";

afterEach(() => {
  vi.unstubAllEnvs();
  read.mockReset();
});

async function viewOf() {
  const out = rendered(await runPage(() => DownloadRoute()));
  const [page] = findElements(out, DownloadPage);
  return page.props as { view: unknown; locale: string };
}

describe("/download page", () => {
  it("renders at request time and hands the manifest's view to the page", async () => {
    read.mockResolvedValue({ state: "available", manifest: sampleManifest() });
    const { view, locale } = await viewOf();
    expect(connection).toHaveBeenCalled();
    expect(view).toMatchObject({ mode: "available", smartScreenHint: true });
    expect(locale).toBe("en");
  });

  it("no manifest → the unavailable view (never a throw)", async () => {
    read.mockResolvedValue({ state: "unavailable", reason: "not-configured" });
    expect((await viewOf()).view).toEqual({ mode: "unavailable" });
  });

  it("offline profile: the launcher's version, and the manifest is not read", async () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("OPENPAIRING_VERSION", "0.1.0-abc1234");
    expect((await viewOf()).view).toEqual({ mode: "offline", version: "0.1.0-abc1234" });
    expect(read).not.toHaveBeenCalled();
  });

  it("has the page title and a description", async () => {
    const meta = await generateMetadata();
    expect(String(meta.title)).toContain("pageTitle.download");
    expect(meta.description).toBe("offlineDownload.metaDescription");
  });
});
