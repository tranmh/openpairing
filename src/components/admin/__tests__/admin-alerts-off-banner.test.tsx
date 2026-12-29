/// <reference types="vitest/globals" />
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminAlertsOffBanner } from "../admin-alerts-off-banner";

describe("AdminAlertsOffBanner", () => {
  it("says the admin alerts are off; a SUPER_ADMIN gets the link to switch them on", () => {
    const html = renderToStaticMarkup(<AdminAlertsOffBanner isSuperAdmin />);
    expect(html).toContain('role="status"');
    expect(html).toContain("admin.settings.alertsOffBanner");
    expect(html).toContain('href="/admin/system"');
  });

  it("an ADMIN sees the notice without the link", () => {
    const html = renderToStaticMarkup(<AdminAlertsOffBanner isSuperAdmin={false} />);
    expect(html).toContain("admin.settings.alertsOffBanner");
    expect(html).not.toContain('href="/admin/system"');
  });
});
