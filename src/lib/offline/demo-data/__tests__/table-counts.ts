/**
 * The row count of every table, from Prisma's model list — a table added
 * later is counted without touching the demo-data tests.
 */
import { Prisma, type PrismaClient } from "@/generated/prisma/client";

const delegateName = (model: string) => model.charAt(0).toLowerCase() + model.slice(1);

export async function countEveryTable(client: PrismaClient): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const model of Object.values(Prisma.ModelName)) {
    const delegate = (client as unknown as Record<string, { count: () => Promise<number> }>)[delegateName(model)];
    counts[model] = await delegate.count();
  }
  return counts;
}
