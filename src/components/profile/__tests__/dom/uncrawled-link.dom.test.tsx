// @vitest-environment happy-dom
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
import { renderDom, screen } from "@/test/dom";
import { router } from "@/test/dom/mocks";
import { CompareButton } from "../../compare-button";
import { ClaimProfileLink } from "../../claim-profile-link";

/**
 * The per-player links of a player page carry no href: a scraper reading the
 * HTML finds nothing to follow (see uncrawled-link.tsx), a person clicking
 * still gets there.
 */
describe("per-player links without an href", () => {
  it("compare: a button, no link in the markup, a click opens the compare page with side A", async () => {
    const { user, container } = renderDom(<CompareButton slug="fide-123 4" />);
    expect(container.querySelector("a")).toBeNull();
    expect(container.innerHTML).not.toContain("compare?a=");
    await user.click(screen.getByRole("button", { name: "playerCompare.button" }));
    expect(router.push).toHaveBeenCalledWith("/public/players/compare?a=fide-123%204");
  });

  it("claim: a button, no link in the markup, a click opens the claim form for the key", async () => {
    const { user, container } = renderDom(<ClaimProfileLink profileKey="dsb-12345-1">Claim</ClaimProfileLink>);
    expect(container.querySelector("a")).toBeNull();
    expect(container.innerHTML).not.toContain("profile/claim");
    await user.click(screen.getByRole("button", { name: "Claim" }));
    expect(router.push).toHaveBeenCalledWith("/public/profile/claim?key=dsb-12345-1");
  });

  it("ctrl-click opens a new tab instead of navigating here", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { user } = renderDom(<ClaimProfileLink profileKey="k">Claim</ClaimProfileLink>);
    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("button", { name: "Claim" }));
    await user.keyboard("{/Control}");
    expect(open).toHaveBeenCalledWith("/public/profile/claim?key=k", "_blank", "noopener");
    expect(router.push).not.toHaveBeenCalled();
  });
});
