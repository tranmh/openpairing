import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * The "Save paper?" print dialog, the print button that opens it and the
 * print-only banner, rendered and driven without a DOM:
 *
 * - The Base UI alert dialog renders its popup through a portal, which static
 *   rendering skips; `@/components/ui/alert-dialog` is replaced by stand-ins
 *   that render their content inline with the real `data-slot` names. The
 *   real primitive is rendered on its own for the overlay check.
 * - The dialog and the button are mounted with src/test/component-harness.ts:
 *   a test presses a button by calling the `onClick` of the Button in the
 *   component's element tree, renders again to see the new state (copied,
 *   open, the QR image) and runs the effects to build the QR code. State is
 *   only ever changed through the components' own handlers and effects.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

vi.mock("@/components/ui/alert-dialog", () => {
  const slot = (name: string, tag = "div") => {
    const Slot = ({ children, className }: { children?: React.ReactNode; className?: string }) =>
      React.createElement(tag, { "data-slot": name, className }, children);
    return Slot;
  };
  return {
    AlertDialog: ({ open, children }: { open: boolean; children?: React.ReactNode }) =>
      open ? React.createElement("div", { "data-slot": "alert-dialog" }, children) : null,
    AlertDialogContent: ({
      size,
      className,
      children,
    }: {
      size?: string;
      className?: string;
      children?: React.ReactNode;
    }) => React.createElement("div", { "data-slot": "alert-dialog-content", "data-size": size, className }, children),
    AlertDialogHeader: slot("alert-dialog-header"),
    AlertDialogFooter: slot("alert-dialog-footer"),
    AlertDialogMedia: slot("alert-dialog-media"),
    AlertDialogTitle: slot("alert-dialog-title", "h2"),
    AlertDialogDescription: slot("alert-dialog-description", "p"),
  };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,UVI=") } }));

import QRCode from "qrcode";
import { toast } from "sonner";
import { PrintConfirmDialog, type PrintConfirmDialogProps } from "../print-confirm-dialog";
import { PrintButton } from "../print-button";
import { PrintBanner } from "../print-banner";
import { Button } from "@/components/ui/button";
import { byType, findAll, mountComponent, textOf, type Mounted } from "@/test/component-harness";

const LIVE_URL = "https://openpairing.example/public/tournaments/example-open-2026-with-a-long-slug/standings";

type DialogProps = PrintConfirmDialogProps;
type ButtonProps = React.ComponentProps<typeof PrintButton>;

/** The mounted component of the test (dialog or print button). */
let mounted: Mounted<DialogProps> | Mounted<ButtonProps>;

function mountDialog(props: Partial<DialogProps> = {}) {
  const onOpenChange = vi.fn();
  const m = mountComponent(PrintConfirmDialog, { open: true, onOpenChange, liveUrl: LIVE_URL, ...props });
  mounted = m;
  return { m, onOpenChange, html: m.render().html };
}

/** First render of a freshly mounted dialog. */
function renderDialog(props: Partial<DialogProps> = {}) {
  const { html, onOpenChange } = mountDialog(props);
  return { html, onOpenChange };
}

const html = () => mounted.render().html;

/** Press the Button labelled `label` (aria-label or text) in the mounted component's tree. */
function press(label: string): unknown {
  const buttons = findAll(mounted.render().tree, byType(Button));
  const button = buttons.find((b) => b.props["aria-label"] === label || textOf(b.props.children) === label);
  expect(button, `a button labelled ${label}`).toBeDefined();
  return (button!.props.onClick as () => unknown)();
}

/** The copy button's markup in the current render. */
const copyButton = () => element(html(), 'aria-label="print.copyLink"', "button");

/** The markup of the element whose opening tag carries `marker`, up to its closing tag. */
function element(html: string, marker: string, tag = "div"): string {
  const at = html.indexOf(marker);
  expect(at, `${marker} renders`).toBeGreaterThan(-1);
  const start = html.lastIndexOf("<", at);
  return html.slice(start, html.indexOf(`</${tag}>`, at) + tag.length + 3);
}

const printSpy = vi.fn();
const writeText = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(QRCode.toDataURL).mockClear();
  printSpy.mockClear();
  writeText.mockReset();
  vi.stubGlobal("window", { print: printSpy });
  vi.stubGlobal("navigator", { clipboard: { writeText } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PrintConfirmDialog", () => {
  it("renders nothing while closed and the dialog while open", () => {
    expect(renderDialog({ open: false }).html).toBe("");
    expect(renderDialog().html).toContain('data-slot="alert-dialog-content"');
  });

  it("is an alert dialog with a title and a description", () => {
    const { html } = renderDialog();
    expect(element(html, 'data-slot="alert-dialog-title"', "h2")).toContain(">print.savePaper<");
    expect(element(html, 'data-slot="alert-dialog-description"', "p")).toContain(">print.savePaperDescription<");
  });

  it("uses the print.* i18n namespace", () => {
    const { html } = renderDialog();
    for (const key of ["savePaper", "liveUrl", "scanToOpen", "cancel", "continuePrint", "copyLink"]) {
      expect(html, key).toContain(`print.${key}`);
    }
  });

  it("offers a Continue and a Cancel action in the footer", () => {
    const footer = element(renderDialog().html, 'data-slot="alert-dialog-footer"');
    expect(footer).toContain(">print.cancel</button>");
    expect(footer).toContain(">print.continuePrint</button>");
  });

  it("Cancel closes the dialog and prints nothing", () => {
    const { onOpenChange } = renderDialog();
    press("print.cancel");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    vi.runAllTimers();
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("calls window.print() on Continue", () => {
    renderDialog();
    press("print.continuePrint");
    vi.runAllTimers();
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("defers window.print() until after the dialog close animation finishes", () => {
    // The AlertDialog primitive applies a body scroll-lock (overflow:hidden +
    // padding-right) while the dialog is open, and only releases it after the
    // closing animation. If window.print() ran synchronously inside the
    // Continue handler, the print viewport would capture the body in its
    // locked state — the printed page comes out blank with the table shifted
    // off the right edge.
    const { onOpenChange } = renderDialog();
    press("print.continuePrint");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(printSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100); // the close animation (data-closed:duration-100)
    expect(printSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it("defers the onContinue callback the same way (so bulk navigation also waits), instead of printing", () => {
    // onContinue is used by the bulk-output dialog to router.push() to the
    // multi-report bundle page. If it fired synchronously while body styles
    // are locked, the next page would render with the same shift.
    const onContinue = vi.fn();
    const { onOpenChange } = renderDialog({ onContinue });
    press("print.continuePrint");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onContinue).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onContinue).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("closing the dialog resets the copied state", async () => {
    writeText.mockResolvedValue(undefined);
    const { onOpenChange } = renderDialog();
    await press("print.copyLink");
    expect(copyButton()).toContain("lucide-check");
    press("print.cancel");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // Long before the 2 s reset timer: closing did it.
    expect(copyButton()).toContain("lucide-copy");
    expect(copyButton()).not.toContain("lucide-check");
  });

  it("copies the live URL with navigator.clipboard and confirms it", async () => {
    writeText.mockResolvedValue(undefined);
    renderDialog();
    await press("print.copyLink");
    expect(writeText).toHaveBeenCalledWith(LIVE_URL);
    expect(toast.success).toHaveBeenCalledWith("print.linkCopied");
    expect(toast.error).not.toHaveBeenCalled();
    expect(copyButton()).toContain("lucide-check");
    vi.advanceTimersByTime(1999);
    expect(copyButton()).toContain("lucide-check");
    vi.advanceTimersByTime(1);
    expect(copyButton()).toContain("lucide-copy");
  });

  it("a failed copy says so, not 'Link copied' (altbach-day FINDING-42)", async () => {
    writeText.mockRejectedValue(new Error("not allowed"));
    renderDialog();
    await press("print.copyLink");
    expect(toast.error).toHaveBeenCalledWith("print.linkCopyFailed");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalledWith("print.linkCopied");
    expect(copyButton()).toContain("lucide-copy");
    expect(copyButton()).not.toContain("lucide-check");
  });

  it("the copy button shows a check mark once copied", async () => {
    writeText.mockResolvedValue(undefined);
    expect(element(renderDialog().html, 'aria-label="print.copyLink"', "button")).toContain("lucide-copy");
    await press("print.copyLink");
    expect(copyButton()).toContain("lucide-check");
  });

  it("shows the live URL in a box that can shrink below its content width and wraps long links", () => {
    // Without min-w-0, a flex item's intrinsic min-width is its content
    // width — the long URL pushes the row wider than the dialog box; a
    // break class lets a URL without spaces wrap instead of poking out.
    const code = element(renderDialog().html, "<code", "code");
    expect(code).toContain(`>${LIVE_URL}</code>`);
    expect(code).toMatch(/class="[^"]*\bmin-w-0\b/);
    expect(code).toMatch(/class="[^"]*\b(break-all|break-words|wrap-anywhere)\b/);
  });

  it("uses AlertDialogMedia for the eco icon", () => {
    // The AlertDialogHeader grid layout assumes the icon lives in the
    // dedicated `data-slot=alert-dialog-media` cell. Putting a custom
    // <div> there silently breaks the header's responsive grid.
    const header = element(renderDialog().html, 'data-slot="alert-dialog-header"');
    expect(element(header, 'data-slot="alert-dialog-media"')).toContain("lucide-recycle");
  });

  it("sets a wide-enough max-width on the dialog content (data-attribute override)", () => {
    // The primitive caps default size at max-w-sm (384px). The QR code +
    // URL row need ~max-w-md (448px) to feel uncramped. Plain
    // `sm:max-w-md` loses the specificity battle with `data-[size=default]`
    // — must override via the same data-attribute prefix.
    const content = element(renderDialog().html, 'data-slot="alert-dialog-content"');
    const open = content.slice(0, content.indexOf(">") + 1);
    expect(open).toContain('data-size="default"');
    expect(open).toMatch(/data-\[size=default\][^"\s]*max-w-(md|lg)/);
  });

  it("renders a QR code of the live URL from the qrcode package", async () => {
    const { m } = mountDialog();
    // No image before the data URL exists.
    expect(html()).not.toContain("<img");
    m.runEffects();
    expect(QRCode.toDataURL).toHaveBeenCalledWith(LIVE_URL, expect.anything());
    await vi.mocked(QRCode.toDataURL).mock.results[0].value;
    await Promise.resolve();
    // Then the image shows it.
    expect(html()).toMatch(/<img [^>]*src="data:image\/png;base64,UVI="[^>]*alt="print.qrCode"/);
  });

  it("does not build the QR code while closed", () => {
    const { m } = mountDialog({ open: false });
    m.runEffects();
    expect(QRCode.toDataURL).not.toHaveBeenCalled();
  });
});

describe("AlertDialog primitive", () => {
  it("AlertDialogOverlay is hidden in print so its fixed-position backdrop cannot leak onto the printed page", async () => {
    // Defence-in-depth: even if timing slips, the overlay (fixed inset-0
    // bg-black/10) should never appear on paper.
    vi.unstubAllGlobals(); // Base UI reads the real (absent) window / navigator.
    const real = await vi.importActual<typeof import("@/components/ui/alert-dialog")>(
      "@/components/ui/alert-dialog",
    );
    const html = renderToStaticMarkup(
      React.createElement(real.AlertDialog, { open: true }, React.createElement(real.AlertDialogOverlay)),
    );
    const overlay = element(html, 'data-slot="alert-dialog-overlay"');
    expect(overlay).toMatch(/class="[^"]*\bfixed\b/);
    expect(overlay).toMatch(/class="[^"]*\bprint:hidden\b/);
  });
});

describe("PrintButton", () => {
  function mountButton(props: Partial<ButtonProps> = {}) {
    const m = mountComponent(PrintButton, { liveUrl: LIVE_URL, ...props });
    mounted = m;
    return m;
  }

  it("renders the Printer icon and is print:hidden", () => {
    const button = element(mountButton().render().html, "<button", "button");
    expect(button).toContain("lucide-printer");
    expect(button).toContain(">print.printShortLabel</button>");
    expect(button).toMatch(/class="[^"]*\bprint:hidden\b/);
  });

  it("opens the PrintConfirmDialog for its live URL", () => {
    const m = mountButton();
    expect(m.render().html).not.toContain('data-slot="alert-dialog"');
    press("print.printShortLabel");
    const open = m.render().html;
    expect(open).toContain('data-slot="alert-dialog"');
    expect(element(open, "<code", "code")).toContain(`>${LIVE_URL}</code>`);
  });

  it("hands its onContinue to the dialog", () => {
    const onContinue = vi.fn();
    const m = mountButton({ onContinue });
    press("print.printShortLabel");
    // The dialog as the button renders it, mounted with the props it got.
    const [dialog] = findAll(m.render().tree, byType(PrintConfirmDialog));
    expect(dialog.props).toMatchObject({ open: true, liveUrl: LIVE_URL, onContinue });
    mounted = mountComponent(PrintConfirmDialog, dialog.props as unknown as DialogProps);
    press("print.continuePrint");
    vi.runAllTimers();
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it("closes when the dialog asks to", () => {
    const m = mountButton();
    press("print.printShortLabel");
    const [dialog] = findAll(m.render().tree, byType(PrintConfirmDialog));
    (dialog.props.onOpenChange as (open: boolean) => void)(false);
    expect(m.render().html).not.toContain('data-slot="alert-dialog"');
  });
});

describe("PrintBanner", () => {
  const html = () => renderToStaticMarkup(React.createElement(PrintBanner, { liveUrl: LIVE_URL }));

  it("is hidden on screen and visible only in print", () => {
    // Tailwind: hidden + print:block makes it appear only on the printed page
    const banner = element(html(), 'data-testid="print-banner"');
    expect(banner).toMatch(/class="(?:[^"]*\s)?hidden\s/);
    expect(banner).toMatch(/class="[^"]*\bprint:block\b/);
  });

  it("renders the live URL it is given", () => {
    expect(html()).toContain(`print.printBannerPrefix: ${LIVE_URL}`);
  });

  it("renders no interactive control: it is purely decorative on the printout", () => {
    expect(html()).not.toMatch(/<(button|a|input|select|textarea)\b/);
    expect(html()).not.toMatch(/\b(role|tabindex)=/);
  });
});
