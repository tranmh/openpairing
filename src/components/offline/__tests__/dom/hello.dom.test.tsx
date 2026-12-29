// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";

/**
 * Phase 3c: the daily hello's switch on the Offline & Sync page, its
 * first-start notice and the "update available" hint (dismissed per
 * version). Real clicks against a fake API; axe on each.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import userEvent from "@testing-library/user-event";
import { HelloCard } from "../../hello-card";
import { HelloNotice } from "../../hello-notice";
import { renderDom, screen, waitFor } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";
import type { HelloView } from "@/lib/offline/hello";

const URL_ = "/api/offline/local/hello";
const view = (patch: Partial<HelloView> = {}): HelloView => ({ enabled: true, offByLauncher: false, disclosureSeen: false, lastSuccessAt: null, appVersion: "0.3.0-abc1234", update: null, ...patch });

async function axeViolations(el: Element) {
  const axe = (await import("axe-core")).default;
  const result = await axe.run(el, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

describe("HelloCard — the switch on the Offline & Sync page", () => {
  it("says exactly what is sent, switches off and on; axe clean", async () => {
    const api = fakeApi().on("PUT", URL_, json(200, { hello: view({ enabled: false }) }));
    const user = userEvent.setup();
    renderDom(<HelloCard initial={view({ lastSuccessAt: "2026-12-17T10:00:00.000Z" })} />);
    const card = screen.getByTestId("sync-hello");
    expect(card.textContent).toContain("offlineHello.card.explain");
    expect(card.textContent).toContain("offlineHello.card.lastContact");
    expect(screen.getByTestId("sync-hello-state").getAttribute("data-on")).toBe("true");
    expect(await axeViolations(card)).toEqual([]);

    await user.click(screen.getByTestId("sync-hello-toggle"));
    await waitFor(() => expect(api.sent("PUT", URL_)).toHaveLength(1));
    expect(api.sent("PUT", URL_)[0].body).toEqual({ enabled: false });
    await waitFor(() => expect(screen.getByTestId("sync-hello-state").getAttribute("data-on")).toBe("false"));
    expect(screen.getByTestId("sync-hello-toggle").textContent).toContain("offlineHello.card.switchOn");
  });

  it("switched off by the launcher: shown as off, with the reason", () => {
    renderDom(<HelloCard initial={view({ offByLauncher: true })} />);
    expect(screen.getByTestId("sync-hello-state").getAttribute("data-on")).toBe("false");
    expect(screen.getByTestId("sync-hello").textContent).toContain("offlineHello.card.offByLauncher");
  });
});

describe("HelloNotice — first start and update hint", () => {
  it("the notice until 'Got it'; axe clean", async () => {
    const api = fakeApi().on("PUT", URL_, json(200, { hello: view({ disclosureSeen: true }) }));
    const user = userEvent.setup();
    renderDom(<HelloNotice initial={view()} />);
    const notice = screen.getByTestId("hello-notice");
    expect(notice.textContent).toContain("offlineHello.notice.text");
    expect(notice.querySelector('a[href="/sync"]')).not.toBeNull();
    expect(await axeViolations(notice)).toEqual([]);
    await user.click(screen.getByTestId("hello-notice-ok"));
    await waitFor(() => expect(screen.queryByTestId("hello-notice")).toBeNull());
    expect(api.sent("PUT", URL_)[0].body).toEqual({ disclosureSeen: true });
  });

  it("update available: the version, a download link, dismissed for this version; axe clean", async () => {
    const api = fakeApi().on("PUT", URL_, json(200, { hello: view({ disclosureSeen: true }) }));
    const user = userEvent.setup();
    renderDom(<HelloNotice initial={view({ disclosureSeen: true, update: { version: "0.4.0-def5678", downloadUrl: "http://127.0.0.1:3000/download" } })} />);
    const hint = screen.getByTestId("hello-update");
    expect(hint.getAttribute("role")).toBe("status");
    expect(hint.textContent).toContain('"version":"0.4.0-def5678"');
    expect(screen.getByTestId("hello-update-download").getAttribute("href")).toBe("http://127.0.0.1:3000/download");
    expect(await axeViolations(hint)).toEqual([]);
    await user.click(screen.getByTestId("hello-update-dismiss"));
    await waitFor(() => expect(screen.queryByTestId("hello-update")).toBeNull());
    expect(api.sent("PUT", URL_)[0].body).toEqual({ dismissedVersion: "0.4.0-def5678" });
  });

  it("nothing to say: renders nothing", () => {
    const { container } = renderDom(<HelloNotice initial={view({ disclosureSeen: true })} />);
    expect(container.textContent).toBe("");
  });
});
