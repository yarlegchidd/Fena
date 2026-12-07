import type { Prisma } from '../generated/prisma/client.js';

export async function databaseTime(
  tx: Prisma.TransactionClient,
): Promise<Date> {
  const [row] = await tx.$queryRaw<
    Array<{ now: Date }>
  >`SELECT clock_timestamp() AS now`;
  return row.now;
}
