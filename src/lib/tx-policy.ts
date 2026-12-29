/**
 * The timeout policy of interactive transactions that write a
 * tournament-sized number of rows (altbach-day FINDING-19 / FINDING-27).
 *
 * Prisma's defaults — `maxWait` 2 s to get a connection, `timeout` 5 s for
 * the whole callback — are sized for a handful of statements. A schedule of a
 * 92-player WAM, a 500-player restore or a busy server pushed such
 * transactions past 5 s, and the arbiter got a 500 (P2028, "expired
 * transaction") with nothing written. The writers batch their rows
 * (`createMany`), so a normal run takes well under a second; these limits are
 * the ceiling for a slow or loaded database, not the expected duration.
 *
 * What a longer ceiling costs: the transaction keeps its row locks (the
 * tournament's rounds / Player rows / Tournament row, src/lib/rounds/lock.ts)
 * until it ends, so another writer of the SAME tournament waits longer
 * instead of failing; nothing outside the tournament is locked. `maxWait`
 * covers only the wait for a pool connection.
 *
 * - `ROUND_WRITE_TX`: the rows of one round or one schedule — round
 *   generation of all seven types (one round, a whole round-robin / WAM
 *   schedule, a knockout round), regenerate, the round made by hand, result
 *   entry, the stage step of a generation, the implicit-stage self-heal.
 * - `TOURNAMENT_WRITE_TX`: every row of a tournament at once — backup
 *   restore and import, the copy, reset, tournament deletion, type
 *   conversion, split, player move.
 */
export const ROUND_WRITE_TX = { maxWait: 10_000, timeout: 30_000 } as const;
export const TOURNAMENT_WRITE_TX = { maxWait: 10_000, timeout: 120_000 } as const;

/** The options shape both accept (`$transaction(fn, options)`). */
export type TxOptions = { readonly maxWait: number; readonly timeout: number };
