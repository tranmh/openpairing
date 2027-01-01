// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The split of a double elimination before round 1: moves save at once, two players stay in each bracket. */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());

import { KoStartSplit } from "../../ko-start-split";
import { renderDom, screen, toast, waitFor, within } from "@/test/dom";
import { fakeApi, json, type FakeApi } from "@/test/fake-api";

const URL = "/api/tournaments/t1/bracket-starts";
const people = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name, bye: false }));
let api: FakeApi;
beforeEach(() => {
  api = fakeApi();
});

describe("KoStartSplit", () => {
  it("moves a player down, resets to the seeding, and keeps two in a bracket", async () => {
    api.on("PUT", URL, json(200, { ok: true }));
    const { user } = renderDom(<KoStartSplit tournamentId="t1" upper={people("Anna", "Ben", "Cara")} lower={people("Dirk", "Eva")} planned={{ upper: null, lower: null }} />);
    const button = (side: string, name: string) => within(screen.getByTestId(`ko-start-${side}`)).getByRole("button", { name: new RegExp(name) }) as HTMLButtonElement;
    expect(button("lower", "Dirk").disabled).toBe(true);
    await user.click(button("upper", "Cara"));
    await waitFor(() => expect(api.mutations()).toHaveLength(1));
    expect(api.mutations()[0]).toMatchObject({ method: "PUT", url: URL, body: { upper: ["anna", "ben"] } });
    await user.click(screen.getByRole("button", { name: /starts\.reset|Setzliste/ }));
    await waitFor(() => expect(api.mutations()).toHaveLength(2));
    expect(api.mutations()[1].body).toEqual({ upper: null });
  });

  it("shows why a move was refused", async () => {
    api.on("PUT", URL, json(409, { error: "locked" }));
    const { user } = renderDom(<KoStartSplit tournamentId="t1" upper={people("Anna", "Ben", "Cara")} lower={people("Dirk", "Eva")} planned={{ upper: null, lower: null }} />);
    await user.click(within(screen.getByTestId("ko-start-upper")).getAllByRole("button")[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("locked"));
  });
});
