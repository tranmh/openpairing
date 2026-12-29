/**
 * The /download page inside the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2b): the launcher hands its version to the server, and the page shows
 * it instead of offering a download from a server the binary may not reach.
 * Runs after binary.spec.ts (file order, one worker) on the same home: a
 * later start, not the first unpack.
 */
import { request as playwrightRequest, test, expect } from "@playwright/test";
import { binaryEnv, binaryHost, type BinaryHost } from "../../helpers/binary";

test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

const { manifest } = binaryEnv();
let host: BinaryHost;

test.afterAll(async () => {
  if (host && (await host.serverProcesses()) > 0) await host.stop();
});

test("/download shows the running version, no download", async () => {
  host = binaryHost();
  const running = await host.start();
  const ctx = await playwrightRequest.newContext({ baseURL: running.baseUrl });
  try {
    const res = await ctx.get("/download", { headers: { Cookie: "NEXT_LOCALE=en" } });
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-testid="download-offline"');
    expect(html).toContain(`Version ${manifest.version}`);
    expect(html).not.toContain('href="/downloads/');
    expect(html).not.toContain('data-testid="download-unavailable"');
  } finally {
    await ctx.dispose();
  }
});
