import { describe, it, expect } from "vitest";
import { saveFailureFeedback, slugTakenMessage } from "../event-form-logic";

/**
 * Decision 2026-12-13 (open-issues A11, row 9): the event POST answers a
 * taken publicSlug like the PUT, 409 { error, details: { field: "publicSlug" } }.
 * The event form (create and edit) puts that message at the slug field.
 * (react-hook-form runs on the real React outside src/test/component-harness,
 * so the field decision is pinned here, as a pure function.)
 */
describe("slugTakenMessage", () => {
  const taken = { status: 409, error: "slug taken", body: { error: "slug taken", details: { field: "publicSlug" } } };

  it("409 naming the publicSlug field: the server's message", () => {
    expect(slugTakenMessage(taken, "fallback")).toBe("slug taken");
  });

  it("no message in the answer: the fallback", () => {
    expect(slugTakenMessage({ ...taken, error: undefined }, "fallback")).toBe("fallback");
  });

  it.each([
    ["another status", { ...taken, status: 400 }],
    ["another field", { ...taken, body: { error: "x", details: { field: "name" } } }],
    ["Zod issues as details", { status: 409, error: "x", body: { error: "x", details: [{ path: ["publicSlug"] }] } }],
    ["no body", { status: 409, error: "x", body: undefined }],
  ])("%s: not a slug field error", (_name, response) => {
    expect(slugTakenMessage(response, "fallback")).toBeNull();
  });
});

/**
 * Review F11: a refusal that names the slug field is shown at that field
 * only — not a second time as a toast. Any other refusal is a toast.
 */
describe("saveFailureFeedback", () => {
  it("409 naming publicSlug: the field error, no toast", () => {
    const taken = { status: 409, error: "slug taken", body: { error: "slug taken", details: { field: "publicSlug" } } };
    expect(saveFailureFeedback(taken, "fallback")).toEqual({ field: "publicSlug", message: "slug taken" });
  });

  it("any other refusal: a toast with the server's message, else the fallback", () => {
    expect(saveFailureFeedback({ status: 400, error: "bad", body: {} }, "fallback")).toEqual({ toast: "bad" });
    expect(saveFailureFeedback({ status: 500, body: {} }, "fallback")).toEqual({ toast: "fallback" });
  });
});
