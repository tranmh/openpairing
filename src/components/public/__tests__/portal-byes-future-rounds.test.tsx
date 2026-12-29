/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Player bye requests must work for FUTURE rounds (no Round row yet — the
 * portal GET pads them in with id: null) and must be honest about
 * already-PAIRED rounds (request goes to arbiter review, never a false
 * instant approval). The portal client gates the whole section to SWISS,
 * the only type whose generation consumes ExcludedRound entries.
 */
const COMPONENT = join(__dirname, "..", "portal-byes.tsx");
const CLIENT = join(
  __dirname,
  "..",
  "..",
  "..",
  "app",
  "public",
  "tournaments",
  "[slugOrId]",
  "portal",
  "portal-client.tsx",
);

describe("portal-byes future-round requests", () => {
  const src = readFileSync(COMPONENT, "utf-8");

  it("offers synthetic FUTURE rounds alongside PENDING/PAIRED ones", () => {
    expect(src).toContain('"FUTURE"');
  });

  it("requests by roundNumber when the round has no id yet", () => {
    // Future rounds have id: null — the POST body must carry roundNumber
    // instead so the API can create the placeholder Round.
    expect(src).toMatch(/roundNumber/);
    expect(src).toMatch(/id:\s*string\s*\|\s*null/);
  });

  it("does not offer cancel for an APPROVED bye on an already-PAIRED round", () => {
    // The DELETE endpoint 409s in that state (the published pairings already
    // reflect the bye) — the button must not promise a cancellation the API
    // will reject. PENDING requests stay cancellable everywhere.
    expect(src).toMatch(
      /ex\.status === "APPROVED" && r\.status !== "PAIRED"/,
    );
  });

  it("labels requests on already-PAIRED rounds as needing arbiter review", () => {
    // A PAIRED round is already published — the request is stored PENDING
    // for the arbiter, so the button must not promise an instant bye.
    expect(src).toContain('t("requestReview")');
    expect(src).toMatch(/===\s*"PAIRED"/);
  });
});

describe("portal-client SWISS gating for byes", () => {
  const src = readFileSync(CLIENT, "utf-8");

  it("renders PortalByes only for SWISS tournaments", () => {
    expect(src).toMatch(/isSystem\(tournament\.type,\s*"SWISS"\)[\s\S]{0,200}<PortalByes/);
  });
});

describe("portal-byes i18n keys", () => {
  it("requestReview exists in both locales", () => {
    const root = join(__dirname, "..", "..", "..", "..");
    for (const locale of ["de", "en"]) {
      const messages = JSON.parse(
        readFileSync(join(root, "messages", `${locale}.json`), "utf-8"),
      );
      expect(messages.portal.byes.requestReview).toBeTruthy();
    }
  });
});
