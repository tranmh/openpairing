import { describe, expect, test } from "vitest";
import { keepStoredSlugError } from "../event-form-logic";
import { eventDefaults, eventFormSchema } from "@/lib/validations/event";

/**
 * D5.5 in the event form: in edit mode the stored slug the arbiter left
 * alone keeps saving even when it breaks the slug rule; a changed slug meets
 * the rule; other fields' errors always stay. Mirrors the PUT's
 * parseEventUpdate (src/lib/validations/__tests__/slug.arbiter-cases.test.ts).
 */

const err = { message: "No hyphen at the start or end, and no two hyphens in a row" };

/** The errors the schema gives for these form values, field → first issue. */
function schemaErrors(values: Record<string, unknown>) {
  const r = eventFormSchema.safeParse(values);
  const out: Record<string, { message: string }> = {};
  if (!r.success) for (const i of r.error.issues) out[String(i.path[0])] ??= { message: i.message };
  return out;
}

describe("keepStoredSlugError", () => {
  test("create (no stored event): the slug error stays", () => {
    expect(keepStoredSlugError({ publicSlug: err }, { publicSlug: "open-" }, undefined)).toEqual({ publicSlug: err });
  });
  test("edit, stored legacy slug left alone: the slug error goes", () => {
    expect(keepStoredSlugError({ publicSlug: err }, { publicSlug: "open-" }, { publicSlug: "open-" })).toEqual({});
  });
  test("edit, legacy slug changed to another invalid one: the error stays", () => {
    expect(keepStoredSlugError({ publicSlug: err }, { publicSlug: "open--" }, { publicSlug: "open-" })).toEqual({
      publicSlug: err,
    });
  });
  test("edit, case-only change: a change, the error stays", () => {
    expect(keepStoredSlugError({ publicSlug: err }, { publicSlug: "OPEN-" }, { publicSlug: "open-" })).toEqual({
      publicSlug: err,
    });
  });
  test("edit, other field errors stay beside a kept slug", () => {
    const email = { message: "Invalid email" };
    expect(
      keepStoredSlugError({ publicSlug: err, email }, { publicSlug: "open-" }, { publicSlug: "open-" }),
    ).toEqual({ email });
  });
  test("no slug error: errors returned as they are", () => {
    const errors = { name: { message: "Event name is required" } };
    expect(keepStoredSlugError(errors, { publicSlug: "open-" }, { publicSlug: "open-" })).toBe(errors);
  });
  test("edit, stored slug empty (none): nothing to keep", () => {
    expect(keepStoredSlugError({ publicSlug: err }, { publicSlug: "" }, { publicSlug: "" })).toEqual({ publicSlug: err });
  });
});

describe("the form's whole decision, from the schema's errors", () => {
  const LEGACY = ["open-", "-open", "a--b", "Alt-Turnier", "groß-gerau", "cmabc123def456ghi789jkl0m"];
  test.each(LEGACY)("edit: stored %j left alone → no error, saves", (stored) => {
    const values = { ...eventDefaults, name: "Festival", publicSlug: stored };
    expect(keepStoredSlugError(schemaErrors(values), values, values)).toEqual({});
  });
  test.each(LEGACY)("create: the same %j typed → the slug error", (slug) => {
    const values = { ...eventDefaults, name: "Festival", publicSlug: slug };
    expect(Object.keys(keepStoredSlugError(schemaErrors(values), values, undefined))).toEqual(["publicSlug"]);
  });
  test.each(LEGACY)("edit: stored %j changed by appending '--' → the slug error", (stored) => {
    const values = { ...eventDefaults, name: "Festival", publicSlug: `${stored}--` };
    expect(Object.keys(keepStoredSlugError(schemaErrors(values), values, { publicSlug: stored }))).toEqual([
      "publicSlug",
    ]);
  });
});
