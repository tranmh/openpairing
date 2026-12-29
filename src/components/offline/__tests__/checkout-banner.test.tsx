import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * The checkout banner and the Admin → System list of open checkouts
 * (docs/plans/offline-single-binary.md, findings 54 and 56 (5)): holder,
 * device, since and the last push are named; a deleted holder reads
 * "unknown"; Release only for who may release; the list hides itself when the
 * setting is off and nothing is checked out.
 */
vi.mock("next-intl/server", async () => {
  const { translate } = await import("@/test/dom/mocks");
  return {
    getTranslations: vi.fn(async (ns?: string) => (key: string, params?: Record<string, unknown>) => translate(ns, key, params)),
    getFormatter: vi.fn(async () => ({ dateTime: (d: Date) => d.toISOString() })),
  };
});
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
const rows = vi.hoisted(() => ({ value: [] as unknown[] }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/offline/checkout", () => ({ listOpenCheckouts: vi.fn(async () => rows.value) }));

import { CheckoutBanner, type CheckoutBannerProps } from "../checkout-banner";
import { OpenCheckouts } from "../open-checkouts";

const SINCE = new Date("2026-12-17T08:00:00.000Z");
const PUSHED = new Date("2026-12-17T09:30:00.000Z");

async function banner(p: Partial<CheckoutBannerProps> = {}) {
  return renderToStaticMarkup(
    await CheckoutBanner({ tournamentId: "t1", holderName: "Otto", device: "Venue laptop", since: SINCE, lastPushAt: null, canRelease: true, ...p }),
  );
}

describe("CheckoutBanner", () => {
  it("names holder, device and since, says no push yet, offers Release", async () => {
    const html = await banner();
    expect(html).toContain('data-testid="checkout-banner"');
    expect(html).toContain('role="note"');
    expect(html).toContain("offlineSync.banner.title");
    expect(html).toContain('&quot;holder&quot;:&quot;Otto&quot;');
    expect(html).toContain('&quot;device&quot;:&quot;Venue laptop&quot;');
    expect(html).toContain(SINCE.toISOString());
    expect(html).toContain("offlineSync.banner.noPushYet");
    expect(html).toContain('data-testid="checkout-release"');
  });

  it("shows the last push", async () => {
    const html = await banner({ lastPushAt: PUSHED });
    expect(html).toContain(`offlineSync.banner.lastPush{&quot;at&quot;:&quot;${PUSHED.toISOString()}&quot;}`);
    expect(html).not.toContain("noPushYet");
  });

  it("a deleted holder and a missing device read unknown, never empty", async () => {
    const html = await banner({ holderName: null, device: null });
    expect(html).toContain('&quot;holder&quot;:&quot;offlineSync.banner.unknownHolder&quot;');
    expect(html).toContain('&quot;device&quot;:&quot;?&quot;');
  });

  it("no Release for who may not release (a READ_ONLY arbiter)", async () => {
    expect(await banner({ canRelease: false })).not.toContain("checkout-release");
  });
});

describe("OpenCheckouts (Admin → System)", () => {
  const render = async (syncEnabled: boolean) => {
    const el = await OpenCheckouts({ syncEnabled });
    return el ? renderToStaticMarkup(el) : "";
  };

  it("hidden when the setting is off and nothing is checked out", async () => {
    rows.value = [];
    expect(await render(false)).toBe("");
  });

  it("the empty text while the setting is on", async () => {
    rows.value = [];
    const html = await render(true);
    expect(html).toContain('data-testid="open-checkouts-empty"');
  });

  it("lists a checkout that outlived the setting: tournament link, holder (or unknown), device, since, last push, Release", async () => {
    rows.value = [
      { tournamentId: "t1", name: "Spring Open", holder: { id: "u1", name: "Otto" }, device: "Laptop A", since: SINCE, lastPushAt: PUSHED },
      { tournamentId: "t2", name: "Club Cup", holder: { id: "u2", name: null }, device: null, since: SINCE, lastPushAt: null },
    ];
    const html = await render(false);
    expect(html).toContain('href="/tournaments/t1"');
    expect(html).toContain("Spring Open");
    expect(html).toContain("Otto");
    expect(html).toContain("Laptop A");
    expect(html).toContain(PUSHED.toISOString());
    expect(html).toContain("offlineSync.banner.unknownHolder");
    expect(html).toContain("offlineSync.openCheckouts.never");
    expect(html.match(/data-testid="checkout-release"/g)).toHaveLength(2);
  });
});
