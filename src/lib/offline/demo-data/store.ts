/**
 * Reads and writes of the demo-data record (`record.ts`), always fresh from
 * the database (never cached: the removal and the "never synced" check must
 * see every recorded id).
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import {
  DEMO_DATA_SETTING_KEY,
  newLoadingRecord,
  parseDemoDataRecord,
  serializeDemoDataRecord,
  type DemoDataRecord,
} from "./record";

type Executor = PrismaClient | Prisma.TransactionClient;

export async function readDemoDataRecord(client: Executor = db): Promise<DemoDataRecord | null> {
  const row = await client.appSetting.findUnique({ where: { key: DEMO_DATA_SETTING_KEY } });
  return parseDemoDataRecord(row?.value);
}

/**
 * Claims the load: creates the record in state `loading`, or returns null
 * when a record exists already (demo data loaded, loading, or left by a
 * failed / killed run). One INSERT on the primary key: of two loads at the
 * same moment exactly one gets the row.
 */
export async function claimDemoDataLoad(now: Date, client: Executor = db): Promise<DemoDataRecord | null> {
  const record = newLoadingRecord(now);
  try {
    await client.appSetting.create({
      data: { key: DEMO_DATA_SETTING_KEY, value: serializeDemoDataRecord(record) },
    });
    return record;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

export async function writeDemoDataRecord(record: DemoDataRecord, client: Executor = db): Promise<void> {
  await client.appSetting.update({
    where: { key: DEMO_DATA_SETTING_KEY },
    data: { value: serializeDemoDataRecord(record) },
  });
}

export async function deleteDemoDataRecord(client: Executor = db): Promise<void> {
  await client.appSetting.deleteMany({ where: { key: DEMO_DATA_SETTING_KEY } });
}

/**
 * Is this tournament or event part of the recorded demo data? For Phase 3
 * (docs/plans/offline-single-binary.md, "Never synced"): checkout, push and
 * "upload as a new tournament" refuse demo data — it stays on this computer.
 * Without a record (every hosted database) the answer is false.
 */
export async function isDemoData(
  target: { tournamentId: string } | { eventId: string },
  client: Executor = db,
): Promise<boolean> {
  const record = await readDemoDataRecord(client);
  if (!record) return false;
  return "tournamentId" in target
    ? record.rows.tournament.includes(target.tournamentId)
    : record.rows.event.includes(target.eventId);
}
