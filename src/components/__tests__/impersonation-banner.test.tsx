import { describe, test, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/components/end-impersonation-button", () => ({
  EndImpersonationButton: () => null,
}));

import { auth } from "@/lib/auth";
import { ImpersonationBanner } from "@/components/impersonation-banner";

const mockedAuth = vi.mocked(auth);

beforeEach(() => {
  vi.clearAllMocks();
});

function renderTextContent(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(renderTextContent).join("");
  const el = node as ReactElement;
  if (typeof el === "object" && "props" in el) {
    const props = (el as ReactElement<{ children?: unknown }>).props;
    return renderTextContent(props?.children);
  }
  return "";
}

describe("ImpersonationBanner", () => {
  test("renders nothing when there is no session", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const out = await ImpersonationBanner();
    expect(out).toBeNull();
  });

  test("renders nothing when authenticated but not impersonating", async () => {
    mockedAuth.mockResolvedValue({
      user: { id: "u1", role: "ARBITER", name: "U" },
    } as never);
    const out = await ImpersonationBanner();
    expect(out).toBeNull();
  });

  test("renders banner with target and admin names while impersonating", async () => {
    mockedAuth.mockResolvedValue({
      user: {
        id: "target",
        role: "ARBITER",
        name: "Bob Player",
        email: "bob@x",
        impersonatedBy: { id: "admin-1", name: "Alice Admin", email: "a@x" },
      },
    } as never);

    const out = await ImpersonationBanner();
    expect(out).not.toBeNull();

    const flat = renderTextContent(out);
    // Both names must appear in the banner's text content.
    expect(flat).toContain("Bob Player");
    expect(flat).toContain("Alice Admin");
  });

  test("banner is not absolute/sticky-positioned (avoids navbar overlap)", async () => {
    // Both Banner and Navbar previously wanted top-0 sticky — they collided.
    // The banner is now in normal flow at the top of the document.
    mockedAuth.mockResolvedValue({
      user: {
        id: "target",
        role: "ARBITER",
        name: "Bob",
        email: "b@x",
        impersonatedBy: { id: "admin-1", name: "Alice", email: "a@x" },
      },
    } as never);

    const out = (await ImpersonationBanner()) as ReactElement<{ className?: string }>;
    const cls = out.props.className ?? "";
    expect(cls).not.toMatch(/\bsticky\b/);
    expect(cls).not.toMatch(/\bfixed\b/);
    expect(cls).not.toMatch(/\babsolute\b/);
  });
});
