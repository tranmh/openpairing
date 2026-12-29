// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The club page's forms (team leagues, Phase 2; the component tests the
 * review asked for): another organizer's club is read-only (no save, no
 * delete, no venue editing) and, when its contacts are withheld, shows no
 * contact fields; deleting a club that fields teams shows the server's 409
 * `clubHasTeams` and stays on the page; the venue editor (React Hook Form +
 * `clubVenueSchema`) refuses a blank name in place.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { renderDom, router, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";
import { ClubForm } from "../../club-form";
import { ClubVenues } from "../../club-venues";

const club = {
  id: "c1",
  name: "SV Wernau",
  shortName: "SVW",
  zps: "C0327",
  contactName: "Erika Muster",
  contactEmail: "erika@example.org",
  contactPhone: "0711 123",
  website: "",
};

let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
});

describe("ClubForm", () => {
  it("another organizer's club: read-only, no save / delete; contacts withheld → no contact fields", () => {
    renderDom(<ClubForm mode="edit" readOnly contactsHidden initialData={{ ...club, contactName: "", contactEmail: "", contactPhone: "" }} />);
    const form = screen.getByTestId("club-form");
    expect((form.querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(within(form).getByText("league.clubs.readOnly")).toBeTruthy();
    expect(screen.queryByTestId("club-save")).toBeNull();
    expect(within(form).queryByRole("button", { name: "league.clubs.delete" })).toBeNull();
    expect(screen.getByTestId("club-contacts-hidden")).toBeTruthy();
    expect(within(form).queryByLabelText("league.clubs.fields.contactEmail")).toBeNull();
    expect(within(form).getByLabelText("league.clubs.fields.zps")).toBeTruthy();
  });

  it("the owner deletes a club that fields teams: the 409 clubHasTeams is shown, nothing navigates", async () => {
    api.on("DELETE", "/api/league/clubs/c1", json(409, { error: "Der Verein stellt 3 Mannschaften." }));
    const { user } = renderDom(<ClubForm mode="edit" initialData={club} />);
    // A dialog asks first (review finding 15 of Phase 2b: no window.confirm).
    await user.click(screen.getByTestId("club-delete"));
    expect(api.sent("DELETE", "/api/league/clubs/c1")).toHaveLength(0);
    await user.click(screen.getByTestId("club-delete-confirm-button"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Der Verein stellt 3 Mannschaften."));
    expect(router.push).not.toHaveBeenCalled();
    // The refusal keeps the dialog open: the director reads it and cancels.
    expect(screen.getByTestId("club-delete-confirm")).toBeTruthy();
    expect(within(screen.getByTestId("club-form")).getByLabelText("league.clubs.fields.contactEmail")).toBeTruthy();
  });
});

describe("ClubVenues", () => {
  const venues = [{ id: "v1", number: 1, name: "Gemeindehalle", address: "Kirchstr. 1", city: "Wernau", notes: "" }];

  it("read-only: no edit and no add buttons", () => {
    renderDom(<ClubVenues clubId="c1" canEdit={false} venues={venues} />);
    expect(screen.queryByTestId("venue-add")).toBeNull();
    expect(screen.queryByRole("button", { name: "league.venues.edit" })).toBeNull();
  });

  it("a blank name is refused in place; a valid venue is posted", async () => {
    api.on("POST", "/api/league/clubs/c1/venues", json(201, {}));
    const { user } = renderDom(<ClubVenues clubId="c1" canEdit venues={venues} />);
    await user.click(screen.getByTestId("venue-add"));
    const editor = screen.getByTestId("venue-editor");
    await user.click(within(editor).getByTestId("venue-save"));
    await waitFor(() => expect(within(editor).getByRole("alert").textContent).toContain("Venue name is required"));
    expect(api.sent("POST", "/api/league/clubs/c1/venues")).toHaveLength(0);

    await user.type(within(editor).getByLabelText(/league\.venues\.fields\.name/), "Bürgerhaus");
    await user.click(within(editor).getByTestId("venue-save"));
    await waitFor(() => expect(api.sent("POST", "/api/league/clubs/c1/venues")).toHaveLength(1));
    expect(api.sent("POST", "/api/league/clubs/c1/venues")[0].body).toMatchObject({ name: "Bürgerhaus" });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it("deleting a venue asks in a dialog first; confirming sends the DELETE", async () => {
    api.on("DELETE", "/api/league/clubs/c1/venues/v1", json(200, {}));
    const { user } = renderDom(<ClubVenues clubId="c1" canEdit venues={venues} />);
    await user.click(screen.getByRole("button", { name: "league.venues.edit" }));
    await user.click(screen.getByTestId("venue-delete"));
    expect(api.sent("DELETE", "/api/league/clubs/c1/venues/v1")).toHaveLength(0);
    await user.click(screen.getByTestId("venue-delete-confirm-button"));
    await waitFor(() => expect(api.sent("DELETE", "/api/league/clubs/c1/venues/v1")).toHaveLength(1));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });
});
