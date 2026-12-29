import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { DemoDataPanel } from "../demo-data-panel";
import { DemoDataPanelClient } from "../demo-data-panel-client";

afterEach(() => vi.unstubAllEnvs());

describe("DemoDataPanel (server wrapper)", () => {
  it("renders nothing, synchronously, outside the offline profile (the hosted page is unchanged)", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    expect(DemoDataPanel({ isAdmin: true, listEmpty: true })).toBeNull();
    expect(renderToStaticMarkup(<DemoDataPanel isAdmin listEmpty />)).toBe("");
  });

  it("renders nothing for a non-admin in the profile", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    expect(DemoDataPanel({ isAdmin: false, listEmpty: true })).toBeNull();
  });

  it("in the profile, for the owner: the part that reads the state on the server", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const el = DemoDataPanel({ isAdmin: true, listEmpty: true });
    expect(el).not.toBeNull();
    expect((el as React.ReactElement<{ listEmpty: boolean }>).props.listEmpty).toBe(true);
  });
});

describe("DemoDataPanelClient", () => {
  it("offer card on an empty list: what, removable, duration, the button", () => {
    const html = renderToStaticMarkup(<DemoDataPanelClient initial={{ state: "none", tournamentCount: 0 }} listEmpty />);
    expect(html).toContain('data-testid="demo-data-offer"');
    for (const key of ["offerTitle", "offerWhat", "offerRemovable", "offerDuration", "offerButton"]) {
      expect(html).toContain(`offlineDemoData.${key}`);
    }
  });

  it("nothing when the user has tournaments and no demo data", () => {
    expect(renderToStaticMarkup(<DemoDataPanelClient initial={{ state: "none", tournamentCount: 0 }} listEmpty={false} />)).toBe("");
  });

  it("progress with a labelled progressbar while a job runs", () => {
    const html = renderToStaticMarkup(
      <DemoDataPanelClient initial={{ state: "loading", tournamentCount: 0, progress: { done: 10, total: 40 } }} listEmpty />,
    );
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="25"');
    expect(html).toContain("offlineDemoData.loadingLabel");
  });

  it("the discreet loaded line with remove; a cut-off run is an alert", () => {
    const loaded = renderToStaticMarkup(<DemoDataPanelClient initial={{ state: "loaded", tournamentCount: 73 }} listEmpty={false} />);
    expect(loaded).toContain('data-testid="demo-data-loaded"');
    expect(loaded).toContain("offlineDemoData.loadedLine");
    expect(loaded).toContain("offlineDemoData.removeButton");
    expect(loaded).not.toContain('role="alert"');
    const cut = renderToStaticMarkup(<DemoDataPanelClient initial={{ state: "incomplete", tournamentCount: 5 }} listEmpty={false} />);
    expect(cut).toContain('role="alert"');
    expect(cut).toContain("offlineDemoData.incompleteLine");
  });
});
