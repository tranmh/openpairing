/**
 * Web push of the generators that write a whole schedule in one go
 * (docs/plans/web-push-notifications.md): every round is mailed, but only the
 * first playable round is pushed — one notification per round at the same
 * moment would flood the phone. The knockout generators push every round
 * they create (a final and its third-place match are played together).
 * Run on the characterization harness: the generator itself, from its plan to
 * the side effects after the commit.
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("next/server", async () => (await import("./mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => (await import("./mocks")).auditMock());
vi.mock("@/lib/notify/round-published", async () => (await import("./mocks")).roundPublishedMock());
vi.mock("@/lib/push/notify-round", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    notifyRoundPush: vi.fn(async (roundId: string, kind: string) => {
      recorder.record("notifyRoundPush", [roundId, kind]);
      return { sent: 0, failed: 0, removed: 0 };
    }),
  };
});
vi.mock("@/lib/pairing/engine", async () => (await import("./mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { recordVariant, VARIANTS } from "./variants";

const variant = (name: string) => {
  const v = VARIANTS.find((x) => x.name === name);
  if (!v) throw new Error(`no variant "${name}"`);
  return v;
};
const count = (log: readonly string[], prefix: string) => log.filter((l) => l.startsWith(prefix)).length;

describe("schedule generators push one round", () => {
  test.each([
    "round-robin: standard schedule of three players (a bye every round)",
    "rr-team: standard schedule of three teams (a team bye every round)",
    "wam: group phase of two groups (a bye in the odd group)",
    "playoff round robin: one cycle over the tied entrants of a pipeline stage",
  ])("%s", async (name) => {
    const { plain } = await recordVariant(variant(name));
    expect(plain.status).toBe(201);
    // The schedule has several rounds, all mailed …
    expect(count(plain.log, "notifyRoundPublished")).toBeGreaterThan(1);
    // … and one push, of kind "paired".
    const pushes = plain.log.filter((l) => l.startsWith("notifyRoundPush"));
    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toContain('"paired"');
  });
});

describe("knockout generators push every round they create", () => {
  test.each([
    "knockout: advance to the final and the third-place match",
    "knockout-team: first round from SETUP (a bye for the top seed)",
  ])("%s", async (name) => {
    const { plain } = await recordVariant(variant(name));
    expect(plain.status).toBe(201);
    const mails = count(plain.log, "notifyRoundPublished");
    expect(mails).toBeGreaterThan(0);
    expect(count(plain.log, "notifyRoundPush")).toBe(mails);
  });
});
