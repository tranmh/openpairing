/**
 * Write-log characterization of the single-elimination knockout transactions (knockout-individual.ts: first round, tiebreak sub-round, advance with or without the third-place match) and the decided bracket (bracket-decided.ts, no transaction); docs/plans/entropy-refactoring-round-2.md,
 * Issue 2, step 0. Every statement from the planner's first read to the side
 * effects after the commit, and the answer, per variant (variants.ts). The
 * snapshots are the contract the move onto `persistGeneratedRound` must keep:
 * never rebaseline them.
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("next/server", async () => (await import("./mocks")).nextServerMock());
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => (await import("./mocks")).auditMock());
vi.mock("@/lib/notify/round-published", async () => (await import("./mocks")).roundPublishedMock());
vi.mock("@/lib/pairing/engine", async () => (await import("./mocks")).engineMock());
vi.mock("@/lib/chess960/draw", async () => (await import("./mocks")).drawMock());
vi.mock("@/lib/row-id", async (importOriginal) =>
  (await import("./mocks")).rowIdMock(await importOriginal<Record<string, unknown>>()),
);

import { characterize, variantsOf } from "./variants";

describe("knockout-individual.ts persist", () => {
  test.each(variantsOf("knockout").map((v) => [v.name, v] as const))("%s", async (_name, v) => {
    expect(await characterize(v)).toMatchSnapshot();
  });
});
