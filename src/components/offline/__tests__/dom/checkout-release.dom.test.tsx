// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";

/**
 * "Release" of the checkout banner (docs/plans/offline-single-binary.md,
 * finding 54): the dialog says what is lost, the reason is required, the
 * request carries it, success refreshes the page; a refusal shows its text
 * and keeps the dialog open.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import userEvent from "@testing-library/user-event";
import { CheckoutReleaseButton } from "../../checkout-release-button";
import { renderDom, screen, waitFor } from "@/test/dom";
import { router, toast } from "@/test/dom/mocks";
import { fakeApi, json } from "@/test/fake-api";

const URL = "/api/tournaments/t1/offline/checkout";

async function openDialog() {
  const user = userEvent.setup();
  renderDom(<CheckoutReleaseButton tournamentId="t1" />);
  await user.click(screen.getByTestId("checkout-release"));
  await waitFor(() => expect(screen.getByText("offlineSync.release.body")).toBeTruthy());
  return user;
}

describe("CheckoutReleaseButton", () => {
  it("explains the consequence and needs a reason before it releases", async () => {
    const api = fakeApi().on("DELETE", URL, json(200, { released: true, syncRevision: 3 }));
    const user = await openDialog();
    expect(screen.getByText("offlineSync.release.title")).toBeTruthy();
    const confirm = screen.getByTestId("checkout-release-confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await user.type(screen.getByTestId("checkout-release-reason"), "   ");
    expect(confirm.disabled).toBe(true);
    await user.type(screen.getByTestId("checkout-release-reason"), "laptop lost");
    expect(confirm.disabled).toBe(false);
    await user.click(confirm);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("offlineSync.release.done"));
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].body).toEqual({ reason: "laptop lost" });
    expect(router.refresh).toHaveBeenCalled();
  });

  it("a refusal shows its text and keeps the dialog", async () => {
    fakeApi().on("DELETE", URL, json(403, { error: "Only the owner or an admin", code: "FORBIDDEN" }));
    const user = await openDialog();
    await user.type(screen.getByTestId("checkout-release-reason"), "why");
    await user.click(screen.getByTestId("checkout-release-confirm"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only the owner or an admin"));
    expect(router.refresh).not.toHaveBeenCalled();
    expect(screen.getByText("offlineSync.release.body")).toBeTruthy();
  });
});
