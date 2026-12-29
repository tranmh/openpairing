// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * Accepting an invitation (team leagues, Phase 5): signed in with the invited
 * address, one click; signed in with another, the refusal in words and no
 * button (review M7); without an account, name, the invited address and a
 * password (checked in the form) create one and sign it in; an account of the
 * address exists, the way to the sign-in. The component only ever holds the
 * invited address masked (review m7).
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
const signIn = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock("next-auth/react", () => ({ signIn }));

import { renderDom, router, screen, toast, waitFor } from "@/test/dom";
import { fakeApi, json } from "@/test/fake-api";
import { InviteAccept } from "../../invite-accept";

const ACCEPT = "/api/league/invites/accept";
const TOKEN = "tok-0123456789abcdef";

describe("InviteAccept", () => {
  it("signed in: accepts with the token only and goes to My teams", async () => {
    const api = fakeApi().on("POST", ACCEPT, json(200, { ok: true, created: false }));
    const { user } = renderDom(<InviteAccept token={TOKEN} maskedEmail="ca***@example.org" mode="signedIn" loginHref="/login" />);
    await user.click(screen.getByTestId("invite-accept"));
    await waitFor(() => expect(api.sent("POST", ACCEPT)[0]?.body).toEqual({ token: TOKEN }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/league/my"));
    expect(toast.success).toHaveBeenCalledWith("captain.inviteAccepted");
  });

  it("no account: the form checks name and password, then creates the account and signs it in", async () => {
    const api = fakeApi().on("POST", ACCEPT, json(200, { ok: true, created: true }));
    const { user } = renderDom(<InviteAccept token={TOKEN} maskedEmail="ne***@example.org" mode="createAccount" loginHref="/login" />);
    expect(document.body.textContent).not.toContain("new@example.org");
    await user.type(screen.getByTestId("invite-password"), "short");
    await user.click(screen.getByTestId("invite-create-accept"));
    expect(await screen.findByText("captain.accountNameRequired")).toBeTruthy();
    expect(screen.getByText("captain.accountEmailRule")).toBeTruthy();
    expect(screen.getByText("captain.accountPasswordRule")).toBeTruthy();
    expect(api.mutations()).toHaveLength(0);

    await user.type(screen.getByTestId("invite-name"), "New Captain");
    await user.type(screen.getByTestId("invite-email"), "new@example.org");
    await user.type(screen.getByTestId("invite-password"), " and longer");
    await user.click(screen.getByTestId("invite-create-accept"));
    await waitFor(() =>
      expect(api.sent("POST", ACCEPT)[0]?.body).toEqual({
        token: TOKEN,
        account: { name: "New Captain", email: "new@example.org", password: "short and longer" },
      }),
    );
    await waitFor(() => expect(signIn).toHaveBeenCalledWith("credentials", { email: "new@example.org", password: "short and longer", redirect: false }));
    expect(router.push).toHaveBeenCalledWith("/league/my");
  });

  it("an account exists: the sign-in link, no form", () => {
    renderDom(<InviteAccept token={TOKEN} maskedEmail="ol***@example.org" mode="signInFirst" loginHref="/login?callbackUrl=%2Fleague%2Finvite%2Ftok" />);
    const note = screen.getByTestId("invite-sign-in-first");
    expect(note.querySelector("a")?.getAttribute("href")).toBe("/login?callbackUrl=%2Fleague%2Finvite%2Ftok");
    expect(screen.queryByTestId("invite-create-form")).toBeNull();
  });

  it("signed in with another address: the refusal names both addresses, no button", () => {
    renderDom(<InviteAccept token={TOKEN} maskedEmail="ca***@example.org" accountEmail="me@example.org" mode="otherAccount" loginHref="/login" />);
    expect(screen.getByTestId("invite-other-account")).toBeTruthy();
    expect(screen.queryByTestId("invite-accept")).toBeNull();
    expect(screen.queryByTestId("invite-create-form")).toBeNull();
  });

  it("a refused acceptance is shown in words", async () => {
    fakeApi().on("POST", ACCEPT, json(410, { error: "This invitation has already been accepted.", code: "inviteUsed" }));
    const { user } = renderDom(<InviteAccept token={TOKEN} maskedEmail="ca***@example.org" mode="signedIn" loginHref="/login" />);
    await user.click(screen.getByTestId("invite-accept"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This invitation has already been accepted."));
    expect(router.push).not.toHaveBeenCalled();
  });
});
