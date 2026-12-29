import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OfflineBadge } from "../offline-badge";

afterEach(() => vi.unstubAllEnvs());

describe("OfflineBadge", () => {
  it("renders nothing outside the offline profile", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "");
    expect(renderToStaticMarkup(<OfflineBadge />)).toBe("");
  });

  it("renders the label with the hint as tooltip and as screen-reader text in the profile", () => {
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    const html = renderToStaticMarkup(<OfflineBadge />);
    expect(html).toContain('data-offline-badge=""');
    expect(html).toContain('title="offlineProfile.badgeHint"');
    expect(html).toContain(">offlineProfile.badge<");
    expect(html).toContain('<span class="sr-only">: offlineProfile.badgeHint</span>');
  });
});
