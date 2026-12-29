import { describe, test, expect } from "vitest";
import type { ReactElement } from "react";

// PublicJsonExportButton has zero test coverage. Its only hook is
// useTranslations (globally mocked), so it's callable directly as a plain
// function.

import { PublicJsonExportButton } from "../public-json-export-button";

function flatten(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flatten).join("");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return flatten(props?.children);
  }
  return "";
}

describe("PublicJsonExportButton", () => {
  test("disabled renders a disabled button with no download link", () => {
    const out = PublicJsonExportButton({
      href: "/api/public/clubs.json",
      disabled: true,
    }) as ReactElement<{ disabled?: boolean; render?: unknown }>;
    expect(out.props.disabled).toBe(true);
    expect(out.props.render).toBeUndefined();
  });

  test("enabled renders an <a download> link via the render prop, pointing at href", () => {
    const out = PublicJsonExportButton({
      href: "/api/public/clubs.json",
    }) as ReactElement<{ disabled?: boolean; render?: ReactElement<{ href?: string; download?: boolean }> }>;
    expect(out.props.disabled).toBeUndefined();
    expect(out.props.render?.props.href).toBe("/api/public/clubs.json");
    expect(out.props.render?.props.download).toBe(true);
  });

  test("uses the provided label when given, falling back to the translated default otherwise", () => {
    const withLabel = flatten(
      PublicJsonExportButton({ href: "/x", label: "Download players" }),
    );
    expect(withLabel).toContain("Download players");

    const withoutLabel = flatten(PublicJsonExportButton({ href: "/x" }));
    expect(withoutLabel).toContain("publicExport.export");
  });

  test("disabled=false explicitly behaves the same as omitted", () => {
    const out = PublicJsonExportButton({
      href: "/x",
      disabled: false,
    }) as ReactElement<{ disabled?: boolean }>;
    expect(out.props.disabled).toBeUndefined();
  });
});
