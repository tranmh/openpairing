import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * "Send reports now" (C1): enabled once the tournament is COMPLETED,
 * disabled with the reason before; a toast reports what was sent.
 */
vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
const { toast, send } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  send: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("../notify-completed-api", () => ({ sendCompletedReports: send }));

import { mountComponent, findOne, byType } from "@/test/component-harness";
import { NotifyCompletedButton } from "../notify-completed-button";

beforeEach(() => vi.clearAllMocks());

function button(tree: unknown) {
  return findOne(tree, (el) => typeof el.props.onClick === "function", "button");
}
const click = (tree: unknown) => (button(tree).props.onClick as () => Promise<void>)();

describe("NotifyCompletedButton", () => {
  it("before the end: disabled, with the reason shown", () => {
    const { html, tree } = mountComponent(NotifyCompletedButton, { tournamentId: "t1", status: "IN_PROGRESS", published: true }).render();
    expect(button(tree).props.disabled).toBe(true);
    expect(html).toContain("tournament.notifyCompleted.disabledReason");
    expect(findOne(tree, byType("p"), "reason")).toBeDefined();
  });

  it("completed but unpublished: disabled, with the publish reason (nothing public to link to)", () => {
    const { html, tree } = mountComponent(NotifyCompletedButton, {
      tournamentId: "t1",
      status: "COMPLETED",
      published: false,
    }).render();
    expect(button(tree).props.disabled).toBe(true);
    expect(html).toContain("tournament.notifyCompleted.notPublishedReason");
    expect(html).not.toContain("tournament.notifyCompleted.disabledReason");
    expect(button(tree).props["aria-describedby"]).toBe("notify-completed-reason-t1");
  });

  it("completed: enabled; a click sends and toasts the counts", async () => {
    send.mockResolvedValue({ ok: true, data: { sent: 4, skipped: 2, failed: 0 } });
    const m = mountComponent(NotifyCompletedButton, { tournamentId: "t1", status: "COMPLETED", published: true });
    const { html, tree } = m.render();
    expect(button(tree).props.disabled).toBe(false);
    expect(html).not.toContain("disabledReason");
    await click(tree);
    expect(send).toHaveBeenCalledWith("t1");
    expect(toast.success).toHaveBeenCalledWith("tournament.notifyCompleted.sent");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("nothing new to send: an info toast", async () => {
    send.mockResolvedValue({ ok: true, data: { sent: 0, skipped: 3, failed: 0 } });
    const m = mountComponent(NotifyCompletedButton, { tournamentId: "t1", status: "COMPLETED", published: true });
    await click(m.render().tree);
    expect(toast.info).toHaveBeenCalledWith("tournament.notifyCompleted.nothingNew");
  });

  it("failed mails or a refusal: an error toast", async () => {
    send.mockResolvedValueOnce({ ok: true, data: { sent: 1, skipped: 0, failed: 2 } });
    const m = mountComponent(NotifyCompletedButton, { tournamentId: "t1", status: "COMPLETED", published: true });
    await click(m.render().tree);
    expect(toast.error).toHaveBeenCalledWith("tournament.notifyCompleted.someFailed");

    send.mockResolvedValueOnce({ ok: false, status: 409, error: "Not finished" });
    await click(m.render().tree);
    expect(toast.error).toHaveBeenLastCalledWith("Not finished");
  });
});
