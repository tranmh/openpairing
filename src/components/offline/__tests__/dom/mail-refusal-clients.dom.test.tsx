// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";

/**
 * Finding 11 (docs/plans/offline-single-binary.md): the offline version sends
 * no mail, and the routes whose whole point is a mail answer the explained
 * refusal (409 `{ error, code: "OFFLINE_UNAVAILABLE", feature: "mail" }`).
 * The two clients that used to hide every non-2xx show its text instead of
 * "sent": the forgot-password page and the login form's e-mail link. Any
 * other answer keeps today's behaviour (the same answer for every address).
 */

vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
vi.mock("next-auth/react", () => ({ signIn: vi.fn() }));

import userEvent from "@testing-library/user-event";
import ForgotPasswordPage from "@/app/forgot-password/page";
import { LoginForm } from "@/app/login/login-form";
import { renderDom, screen, waitFor } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";

const REFUSAL = { error: "No mail in the offline version", code: "OFFLINE_UNAVAILABLE", feature: "mail" };

async function submitEmail(button: RegExp) {
  const user = userEvent.setup();
  await user.type(document.querySelector<HTMLInputElement>('input[name="email"]')!, "p@x.test");
  await user.click(screen.getByRole("button", { name: button }));
}

describe("forgot-password page", () => {
  it("shows the explained refusal instead of 'sent'", async () => {
    const api = fakeApi().on("POST", "/api/auth/forgot-password", json(409, REFUSAL));
    renderDom(<ForgotPasswordPage />);
    await submitEmail(/auth\.sendResetLink/);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(REFUSAL.error));
    expect(screen.queryByText("auth.resetLinkSent")).toBeNull();
    expect(api.requests).toHaveLength(1);
  });

  it.each([200, 400, 429, 500])("answer %i: 'sent', as for every address", async (status) => {
    fakeApi().on("POST", "/api/auth/forgot-password", json(status, status === 200 ? { success: true } : { error: "x" }));
    renderDom(<ForgotPasswordPage />);
    await submitEmail(/auth\.sendResetLink/);
    await waitFor(() => expect(screen.getByText("auth.resetLinkSent")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("login form, e-mail link", () => {
  it("shows the explained refusal instead of the generic message", async () => {
    fakeApi().on("POST", "/api/auth/email-link/request", json(409, REFUSAL));
    renderDom(<LoginForm />);
    await submitEmail(/auth\.sendMagicLink/);
    await waitFor(() => expect(screen.getByText(REFUSAL.error)).toBeTruthy());
    expect(screen.queryByText("auth.invalidCredentials")).toBeNull();
  });

  it("another failure keeps the generic message", async () => {
    fakeApi().on("POST", "/api/auth/email-link/request", json(429, { error: "slow down" }));
    renderDom(<LoginForm />);
    await submitEmail(/auth\.sendMagicLink/);
    await waitFor(() => expect(screen.getByText("auth.invalidCredentials")).toBeTruthy());
    expect(screen.queryByText("slow down")).toBeNull();
  });
});
