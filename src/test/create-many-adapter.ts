/**
 * Route tests of the round generators mock the transaction client with one
 * `create` per model and assert the rows each call received. Since
 * altbach-day FINDING-19 the generators write a round's rows in batches
 * (`writePlannedRows`: one `createMany` each for the games, the team matches
 * and their boards; src/lib/pairing/round-generation/plan.ts). This adapter
 * gives such a mock the `createMany` it now needs, replaying each row through
 * the mocked `create` in order, so the existing per-row assertions keep
 * reading what is written:
 *
 * - a team match's `id` (made by the writer so that its boards can name it)
 *   is taken off the row handed to `create`, and the id `create` answers
 *   stands in for it in the boards' `teamPairingId`;
 * - a model whose mock has no `create`, or already has a `createMany`, is
 *   left as it is.
 *
 * The batching itself (statement count, order, ids) is pinned without this
 * adapter in src/lib/pairing/round-generation/__tests__/plan-rows.test.ts.
 */
type Row = Record<string, unknown>;
type Delegate = { create?: (args: { data: Row }) => unknown; createMany?: unknown; [k: string]: unknown };

export function withCreateMany<T extends object>(tx: T): T {
  const ids = new Map<string, unknown>();
  const target = tx as Record<string, unknown>;
  const adapt = (model: string, map: (row: Row) => Row, remember?: (row: Row, created: unknown) => void) => {
    const delegate = target[model] as Delegate | undefined;
    if (!delegate || typeof delegate.create !== "function" || delegate.createMany) return;
    const create = delegate.create;
    target[model] = {
      ...delegate,
      createMany: async ({ data }: { data: Row[] }) => {
        for (const row of data) {
          const created = await create({ data: map(row) });
          remember?.(row, created);
        }
        return { count: data.length };
      },
    };
  };
  adapt("pairing", (row) => row);
  adapt(
    "teamPairing",
    ({ id: _id, ...row }) => row,
    (row, created) => {
      const answered = (created as { id?: unknown } | undefined)?.id;
      ids.set(row.id as string, answered ?? row.id);
    },
  );
  adapt("boardPairing", (row) =>
    ids.has(row.teamPairingId as string) ? { ...row, teamPairingId: ids.get(row.teamPairingId as string) } : row,
  );
  return tx;
}
