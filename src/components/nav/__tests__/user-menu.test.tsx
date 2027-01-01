import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import { bundleTranslator } from "@/test/bundle-translator";

/**
 * The user-menu trigger is icon-only below `sm`, so its accessible name comes
 * from `aria-label` alone. It must say what the control IS (an account menu),
 * not just whose it is, and it must never be empty — a whitespace-only display
 * name used to leave the button unnamed (axe button-name).
 */

let bundle: Record<string, unknown> = en as Record<string, unknown>;

vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => bundleTranslator(bundle, namespace),
}));
vi.mock("@/app/(dashboard)/actions/sign-out", () => ({ signOutAction: vi.fn() }));

import { UserMenu } from "../user-menu";

function triggerLabel(userName: string): string | null {
  const html = renderToStaticMarkup(<UserMenu userName={userName} userRole="ARBITER" links={[]} />);
  const button = html.match(/<button\b[^>]*>/)?.[0];
  expect(button, "the trigger renders a <button>").toBeDefined();
  const label = button!.match(/\saria-label="([^"]*)"/)?.[1];
  return label === undefined ? null : label.replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

describe("UserMenu trigger accessible name", () => {
  it("names the control and the person", () => {
    bundle = en as Record<string, unknown>;
    const label = triggerLabel("Anna Schmidt");
    expect(label).toContain("Anna Schmidt");
    expect(label).toMatch(/account menu/i);
  });

  it("is localized (de)", () => {
    bundle = de as Record<string, unknown>;
    const label = triggerLabel("Anna Schmidt");
    expect(label).toContain("Anna Schmidt");
    expect(label).toMatch(/kontomenü/i);
  });

  it.each([" ", "", "\t  "])("still has a non-empty name when the display name is %j", (name) => {
    bundle = en as Record<string, unknown>;
    const label = triggerLabel(name);
    expect(label?.trim()).toBeTruthy();
    expect(label).toMatch(/account menu/i);
    // No dangling separator after a blank name ("Account menu: ").
    expect(label!.trim()).not.toMatch(/:$/);
  });
});
