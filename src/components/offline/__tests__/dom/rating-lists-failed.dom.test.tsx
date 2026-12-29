// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";

/**
 * Finding 79: a rating-list download that failed stays visible on the card
 * (not only a toast): which list, what happened, how far it got; an
 * interrupted one offers Resume (continues after the last verified entry)
 * and Start over, any other failure Try again. A download that finished
 * shows the downloaded list (the GET answers the job and the list together).
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import userEvent from "@testing-library/user-event";
import { RatingListsCard } from "../../rating-lists-card";
import { renderDom, screen, waitFor } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";

const URL_ = "/api/offline/local/rating-lists";
const REMOTE = { id: "rl1", type: "DWZ", validityPeriod: "2026-12", importedAt: "2026-12-01T00:00:00.000Z", entryCount: 1037, contentHash: "h", approxBytes: 200_000, update: "not-downloaded" };
const job = (patch: Record<string, unknown>) => ({ remoteId: "rl1", state: "failed", received: 400, total: 1037, error: null, startedAt: "2026-12-17T10:00:00.000Z", finishedAt: "2026-12-17T10:01:00.000Z", ...patch });
const answer = (j: unknown, local: unknown[] = []) => json(200, { remote: [REMOTE], local, job: j, remoteError: null });

async function axeViolations(el: Element) {
  const axe = (await import("axe-core")).default;
  const result = await axe.run(el, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

describe("RatingListsCard — a failed download (finding 79)", () => {
  it("interrupted: names the list, how far it got, Resume continues, Start over begins again; axe clean", async () => {
    const api = fakeApi()
      .on("GET", URL_, answer(job({ error: { code: "INTERRUPTED", params: { received: 400, total: 1037, reason: "NETWORK" } } })))
      .on("POST", URL_, json(202, { job: job({ state: "running" }) }));
    const user = userEvent.setup();
    renderDom(<RatingListsCard connected />);
    const box = await screen.findByTestId("sync-rating-failed");
    expect(box.getAttribute("role")).toBe("alert");
    expect(box.getAttribute("data-code")).toBe("INTERRUPTED");
    expect(box.textContent).toContain("offlineBinary.ratingLists.failed");
    expect(box.textContent).toContain("offlineBinary.errors.INTERRUPTED");
    expect(box.textContent).toContain('"received":400');
    expect(box.textContent).toContain("offlineBinary.ratingLists.interruptedHint");
    expect(await axeViolations(box)).toEqual([]);

    await user.click(screen.getByTestId("sync-rating-resume"));
    await waitFor(() => expect(api.sent("POST", URL_)).toHaveLength(1));
    expect(api.sent("POST", URL_)[0].body).toEqual({ remoteId: "rl1", resume: true });

    await user.click(screen.getByTestId("sync-rating-retry"));
    await waitFor(() => expect(api.sent("POST", URL_)).toHaveLength(2));
    expect(api.sent("POST", URL_)[1].body).toEqual({ remoteId: "rl1" });
    expect(screen.getByTestId("sync-rating-retry").textContent).toContain("offlineBinary.ratingLists.startOver");
  });

  it("any other failure: Try again only, no Resume", async () => {
    fakeApi().on("GET", URL_, answer(job({ error: { code: "VERIFY_FAILED", params: {} } })));
    renderDom(<RatingListsCard connected />);
    const box = await screen.findByTestId("sync-rating-failed");
    expect(box.textContent).toContain("offlineBinary.errors.VERIFY_FAILED");
    expect(screen.queryByTestId("sync-rating-resume")).toBeNull();
    expect(screen.getByTestId("sync-rating-retry").textContent).toContain("offlineBinary.ratingLists.retry");
    expect(await axeViolations(box)).toEqual([]);
  });

  it("not connected: the failure is shown, without buttons", async () => {
    fakeApi().on("GET", URL_, answer(job({ error: { code: "INTERRUPTED", params: { received: 1, total: 2 } } })));
    renderDom(<RatingListsCard connected={false} />);
    await screen.findByTestId("sync-rating-failed");
    expect(screen.queryByTestId("sync-rating-resume")).toBeNull();
    expect(screen.queryByTestId("sync-rating-retry")).toBeNull();
  });

  it("a finished download shows the list; no failure box", async () => {
    fakeApi().on(
      "GET",
      URL_,
      answer(job({ state: "done", received: 1037 }), [{ remoteId: "rl1", localId: "loc", staging: null, type: "DWZ", validityPeriod: "2026-12", importedAt: REMOTE.importedAt, contentHash: "h", entryCount: 1037, baseUrl: "x", downloadedAt: "2026-12-17T10:01:00.000Z" }]),
    );
    renderDom(<RatingListsCard connected />);
    await screen.findByTestId("sync-rating-local");
    expect(screen.queryByTestId("sync-rating-failed")).toBeNull();
  });
});

describe("RatingListsCard — an account that is no arbiter (docs/plans/offline-arbiter-activity.md)", () => {
  it("known from the stored connection: explained, no download offered; axe clean", async () => {
    fakeApi().on("GET", URL_, json(200, { remote: [], local: [], job: null, remoteError: { error: "x", code: "ARBITER_ACCOUNT_REQUIRED" } }));
    renderDom(<RatingListsCard connected arbiterAccount={false} />);
    const box = await screen.findByTestId("sync-rating-arbiter-required");
    expect(box.getAttribute("role")).toBe("alert");
    expect(box.textContent).toContain("offlineBinary.errors.ARBITER_ACCOUNT_REQUIRED");
    expect(screen.queryByText("offlineBinary.ratingLists.noneOnServer")).toBeNull();
    expect(await axeViolations(box)).toEqual([]);
  });

  it("refused by the server (an account changed since the connect): the same explanation instead of the raw error", async () => {
    fakeApi().on("GET", URL_, json(200, { remote: [], local: [], job: null, remoteError: { error: "server text", code: "ARBITER_ACCOUNT_REQUIRED" } }));
    renderDom(<RatingListsCard connected />);
    await screen.findByTestId("sync-rating-arbiter-required");
    expect(screen.queryByText("server text")).toBeNull();
  });

  it("a download refused for it: explained, no Try again", async () => {
    fakeApi().on("GET", URL_, answer(job({ error: { code: "ARBITER_ACCOUNT_REQUIRED", params: {} } })));
    renderDom(<RatingListsCard connected />);
    await screen.findByTestId("sync-rating-arbiter-required");
    expect(screen.queryByTestId("sync-rating-failed")).toBeNull();
    expect(screen.queryByTestId("sync-rating-retry")).toBeNull();
  });
});
