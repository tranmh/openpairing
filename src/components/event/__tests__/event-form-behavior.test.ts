import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// EventForm is a react-hook-form (`useForm`) client component — real hooks,
// can't be direct-call rendered without jsdom. Zero prior coverage.
// Source-scan style, mirroring event-form.tsx's sibling readonly-gating /
// mobile-nav-auth-branch conventions used elsewhere in this batch.
const source = readFileSync(resolve(__dirname, "..", "event-form.tsx"), "utf8");

describe("EventForm — create vs edit mode", () => {
  it("POSTs to /api/events in create mode, PUTs to /api/events/:id in edit mode", () => {
    expect(source).toMatch(
      /mode === "create" \? "\/api\/events" : `\/api\/events\/\$\{initialData\?\.id\}`/,
    );
    expect(source).toMatch(/mode === "create" \? "POST" : "PUT"/);
  });

  it("the delete button only renders in edit mode; create mode renders an empty spacer instead", () => {
    expect(source).toMatch(/mode === "edit" \? \(\s*<button[\s\S]*?onClick=\{onDelete\}/);
    expect(source).toMatch(/\) : \(\s*<span \/>\s*\)/);
  });

  it("redirects to the edit page after a successful save (create AND edit both land there)", () => {
    expect(source).toMatch(/router\.push\(`\/events\/\$\{result\.id\}\/edit`\)/);
  });
});

describe("EventForm — delete flow", () => {
  it("bails out immediately if there is no id to delete (defensive guard)", () => {
    const fnStart = source.indexOf("async function onDelete()");
    const fnBody = source.slice(fnStart, fnStart + 150);
    expect(fnBody).toMatch(/if \(!initialData\?\.id\) return;/);
  });

  it("requires a window.confirm before deleting (destructive action)", () => {
    const fnStart = source.indexOf("async function onDelete()");
    const fnBody = source.slice(fnStart, fnStart + 250);
    expect(fnBody).toMatch(/if \(!window\.confirm\(t\("deleteConfirm"\)\)\) return;/);
  });

  it("redirects to the event list (not the deleted event's own page) after deletion", () => {
    const fnStart = source.indexOf("async function onDelete()");
    const fnBody = source.slice(fnStart, source.indexOf("\n  }", fnStart + 30));
    expect(fnBody).toMatch(/router\.push\("\/events"\)/);
  });
});

describe("EventForm — loading/error/validation wiring", () => {
  it("both submit and delete buttons are disabled while loading", () => {
    const buttons = source.match(/disabled=\{loading\}/g) ?? [];
    expect(buttons.length).toBeGreaterThanOrEqual(2);
  });

  it("the submit button swaps its label to a 'saving' state while loading", () => {
    expect(source).toMatch(/\{loading \? tc\("saving"\) : tc\("save"\)\}/);
  });

  it("a non-ok save response is routed through saveFailureFeedback (field error or toast; behaviour pinned in event-form-logic.test.ts)", () => {
    expect(source).toMatch(/saveFailureFeedback\(response, t\("saveFailed"\)\)/);
  });

  it("uses zodResolver bound to eventFormSchema for validation (not a hand-rolled validator)", () => {
    // Wrapped since D5.5: in edit mode the stored slug left alone keeps
    // saving (keepStoredSlugError, pinned in event-form-logic.arbiter-cases.test.ts).
    expect(source).toMatch(/zodResolver\(eventFormSchema\)/);
    expect(source).toMatch(/keepStoredSlugError\(result\.errors, values, initialData\)/);
  });

  it("every field with a Zod-validatable error (name/publicSlug/dateTo/email/heroImageUrl) renders its own inline error", () => {
    for (const field of ["name", "publicSlug", "dateTo", "email", "heroImageUrl"]) {
      expect(source).toMatch(new RegExp(`errors\\.${field} &&`));
    }
  });

  it("latitude/longitude are registered with valueAsNumber (not left as raw strings)", () => {
    expect(source).toMatch(/register\("latitude", \{ valueAsNumber: true \}\)/);
    expect(source).toMatch(/register\("longitude", \{ valueAsNumber: true \}\)/);
  });

  it("defaults to eventDefaults in create mode, and to initialData in edit mode", () => {
    expect(source).toMatch(/defaultValues: initialData \?\? eventDefaults/);
  });
});
