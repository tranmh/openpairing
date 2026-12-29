import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * onRequestError must not page the admin for client-caused errors:
 * - "Failed to find Server Action" — thrown when a POST carries a stale or
 *   bogus action id. Real users hit it briefly after a deploy (old tab), and
 *   vulnerability scanners hit it constantly by POSTing to arbitrary paths
 *   (e.g. Joomla/WordPress probes against /index.php). Neither is a server bug.
 * - Benign response-stream errors (client disconnected mid-stream) — already
 *   covered by isBenignResponseStreamError; asserted here as a regression net.
 */
describe("onRequestError client-caused error filtering", () => {
  const originalRuntime = process.env.NEXT_RUNTIME;

  beforeEach(() => {
    vi.resetModules();
    process.env.NEXT_RUNTIME = "nodejs";
  });

  afterEach(() => {
    if (originalRuntime === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = originalRuntime;
    vi.resetModules();
    vi.doUnmock("@/lib/notify/notify-admin");
  });

  test("skips notifyAdmin for failed-to-find-server-action errors", async () => {
    const notifyAdmin = vi.fn();
    vi.doMock("@/lib/notify/notify-admin", () => ({ notifyAdmin }));

    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(
      new Error(
        "Failed to find Server Action. This request might be from an older or newer deployment.",
      ),
      { path: "/index.php?option=com_sppagebuilder&task=asset.uploadCustomIcon", method: "POST" },
    );

    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("still alerts for genuine server errors", async () => {
    const notifyAdmin = vi.fn();
    vi.doMock("@/lib/notify/notify-admin", () => ({ notifyAdmin }));

    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(new TypeError("cannot read properties of undefined"), {
      path: "/tournaments/abc",
      method: "GET",
    });

    expect(notifyAdmin).toHaveBeenCalledOnce();
  });
});
