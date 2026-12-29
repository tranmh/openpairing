/// <reference types="vitest/globals" />
// The "Runtime settings" card of Admin → System: the admin-alerts toggle,
// with a confirmation before switching alerts OFF (that silences the 5xx
// alerting) and a toast after the save.
import { describe, expect, it, vi, beforeEach } from "vitest";
import React from "react";

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("../runtime-settings-api", () => ({ putAppSetting: vi.fn() }));

function passthrough(name: string) {
  const Component = ({ children, open }: { children?: React.ReactNode; open?: boolean }) =>
    open === false ? null : <div data-ui={name}>{children}</div>;
  Component.displayName = name;
  return Component;
}
vi.mock("@/components/ui/alert-dialog", () =>
  Object.fromEntries(
    [
      "AlertDialog",
      "AlertDialogContent",
      "AlertDialogHeader",
      "AlertDialogTitle",
      "AlertDialogDescription",
      "AlertDialogFooter",
      "AlertDialogCancel",
      "AlertDialogAction",
    ].map((name) => [name, passthrough(name)]),
  ),
);

import { toast } from "sonner";
import { mountComponent } from "@/test/component-harness";
import { findAll, findOne, textOf } from "@/test/element-tree";
import { putAppSetting } from "../runtime-settings-api";
import { RuntimeSettingsCard } from "../runtime-settings-card";

const put = vi.mocked(putAppSetting);

const ON = { key: "notify.adminEnabled" as const, value: true, source: "environment" as const, environmentValue: true };
const OFF = { key: "notify.adminEnabled" as const, value: false, source: "database" as const, environmentValue: true };

const byTestId = (id: string) => (el: { props: Record<string, unknown> }) => el.props["data-testid"] === id;

beforeEach(() => vi.clearAllMocks());

describe("RuntimeSettingsCard", () => {
  it("shows the state and where it comes from", () => {
    const on = mountComponent(RuntimeSettingsCard, { initial: ON }).render();
    expect(on.html).toContain("admin.settings.title");
    expect(on.html).toContain("admin.settings.adminAlertsOn");
    expect(on.html).toContain("admin.settings.sourceEnvironment");
    const off = mountComponent(RuntimeSettingsCard, { initial: OFF }).render();
    expect(off.html).toContain("admin.settings.adminAlertsOff");
    expect(off.html).toContain("admin.settings.sourceDatabase");
  });

  it("switching alerts OFF asks first; only the confirmation saves", async () => {
    put.mockResolvedValue({ ok: true, status: 200, data: { setting: OFF } } as never);
    const card = mountComponent(RuntimeSettingsCard, { initial: ON });
    let view = card.render();
    expect(view.html).not.toContain("admin.settings.confirmOffTitle");

    (findOne(view.tree, byTestId("admin-alerts-toggle")).props.onClick as () => void)();
    view = card.render();
    expect(view.html).toContain("admin.settings.confirmOffTitle");
    expect(put).not.toHaveBeenCalled();

    await (findOne(view.tree, byTestId("admin-alerts-confirm-off")).props.onClick as () => Promise<void>)();
    view = card.render();
    expect(put).toHaveBeenCalledWith("notify.adminEnabled", false);
    expect(toast.success).toHaveBeenCalledWith("admin.settings.saved");
    expect(view.html).toContain("admin.settings.adminAlertsOff");
    expect(view.html).not.toContain("admin.settings.confirmOffTitle");
    // The alerts-off banner comes from the server layout: the route refreshes.
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("switching alerts ON saves at once", async () => {
    put.mockResolvedValue({ ok: true, status: 200, data: { setting: { ...OFF, value: true } } } as never);
    const card = mountComponent(RuntimeSettingsCard, { initial: OFF });
    await (findOne(card.render().tree, byTestId("admin-alerts-toggle")).props.onClick as () => Promise<void>)();
    expect(put).toHaveBeenCalledWith("notify.adminEnabled", true);
    expect(card.render().html).toContain("admin.settings.adminAlertsOn");
  });

  it("a failed save keeps the old state and says so", async () => {
    put.mockResolvedValue({ ok: false, status: 403, error: "forbidden", body: {} } as never);
    const card = mountComponent(RuntimeSettingsCard, { initial: OFF });
    await (findOne(card.render().tree, byTestId("admin-alerts-toggle")).props.onClick as () => Promise<void>)();
    expect(toast.error).toHaveBeenCalledWith("forbidden");
    expect(card.render().html).toContain("admin.settings.adminAlertsOff");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("the toggle's accessible name is its visible text (WCAG 2.5.3)", () => {
    const toggle = findOne(mountComponent(RuntimeSettingsCard, { initial: ON }).render().tree, byTestId("admin-alerts-toggle"));
    expect(toggle.props["aria-label"]).toBeUndefined();
    expect(toggle.props.role).toBeUndefined();
    expect(textOf(toggle.props.children)).toBe("admin.settings.turnOff");
    // The setting's name and state describe it.
    expect(toggle.props["aria-describedby"]).toEqual(expect.any(String));
  });

  it("a stored value offers \"use server default\", naming the default; the environment's value offers none", () => {
    const stored = mountComponent(RuntimeSettingsCard, { initial: { ...OFF, environmentValue: true } }).render();
    const reset = findOne(stored.tree, byTestId("admin-alerts-use-default"));
    expect(textOf(reset.props.children)).toContain("admin.settings.useDefault");
    expect(textOf(reset.props.children)).toContain("admin.settings.adminAlertsOn");
    const env = mountComponent(RuntimeSettingsCard, { initial: ON }).render();
    expect(findAll(env.tree, byTestId("admin-alerts-use-default"))).toHaveLength(0);
  });

  it("\"use server default\" saves value null and refreshes", async () => {
    put.mockResolvedValue({ ok: true, status: 200, data: { setting: ON, changed: true } } as never);
    const card = mountComponent(RuntimeSettingsCard, { initial: { ...OFF, environmentValue: true } });
    await (findOne(card.render().tree, byTestId("admin-alerts-use-default")).props.onClick as () => Promise<void>)();
    expect(put).toHaveBeenCalledWith("notify.adminEnabled", null);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(card.render().html).toContain("admin.settings.sourceEnvironment");
  });

  it("\"use server default\" asks first when the default switches alerts off", async () => {
    put.mockResolvedValue({ ok: true, status: 200, data: { setting: { ...ON, value: false, environmentValue: false }, changed: true } } as never);
    const stored = { key: "notify.adminEnabled" as const, value: true, source: "database" as const, environmentValue: false };
    const card = mountComponent(RuntimeSettingsCard, { initial: stored });
    let view = card.render();
    (findOne(view.tree, byTestId("admin-alerts-use-default")).props.onClick as () => void)();
    view = card.render();
    expect(view.html).toContain("admin.settings.confirmOffTitle");
    expect(put).not.toHaveBeenCalled();
    await (findOne(view.tree, byTestId("admin-alerts-confirm-off")).props.onClick as () => Promise<void>)();
    expect(put).toHaveBeenCalledWith("notify.adminEnabled", null);
  });
});
