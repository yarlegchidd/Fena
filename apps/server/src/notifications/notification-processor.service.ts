import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { databaseTime } from '../database/database-time.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { EmailSimulator } from './email-simulator.service.js';

@Injectable()
export class NotificationProcessor {
  constructor(
    private readonly database: PrismaService,
    private readonly email: EmailSimulator,
  ) {}

  async claim(jobId?: string) {
    return this.database.$transaction(async (tx) => {
      const filter = jobId ? Prisma.sql`AND "id" = ${jobId}` : Prisma.empty;
      const exhausted = await tx.$queryRaw<
        Array<{ id: string; eventKey: string }>
      >(
        Prisma.sql`SELECT "id", "eventKey" FROM "NotificationJob" WHERE "status" = 'PROCESSING' AND "leaseUntil" <= clock_timestamp() AND "attempts" >= "maxAttempts" ${filter} ORDER BY "leaseUntil", "id" LIMIT 20 FOR UPDATE SKIP LOCKED`,
      );
      for (const stale of exhausted) {
        const delivered = await tx.simulatedEmail.findUnique({
          where: { eventKey: stale.eventKey },
        });
        await tx.notificationJob.update({
          where: { id: stale.id },
          data: {
            status: delivered ? 'COMPLETED' : 'FAILED',
            completedAt: delivered ? await databaseTime(tx) : null,
            leaseUntil: null,
            leaseToken: null,
            lastError: delivered
              ? null
              : 'Delivery lease expired after the final attempt',
          },
        });
      }
      const candidates = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT "id" FROM "NotificationJob" WHERE "attempts" < "maxAttempts" AND (("status" = 'PENDING' AND "nextAttemptAt" <= clock_timestamp()) OR ("status" = 'PROCESSING' AND "leaseUntil" <= clock_timestamp())) ${filter} ORDER BY "nextAttemptAt", "id" LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      if (candidates.length === 0) return null;
      const now = await databaseTime(tx);
      return tx.notificationJob.update({
        where: { id: candidates[0].id },
        data: {
          status: 'PROCESSING',
          attempts: { increment: 1 },
          leaseToken: randomUUID(),
          leaseUntil: new Date(now.getTime() + 30_000),
        },
      });
    });
  }

  async processOne(jobId?: string): Promise<boolean> {
    const job = await this.claim(jobId);
    if (!job) return false;
    try {
      if (!(await this.email.deliver(job))) return true;
      const now = await databaseTime(this.database);
      await this.database.notificationJob.updateMany({
        where: {
          id: job.id,
          status: 'PROCESSING',
          leaseToken: job.leaseToken,
          leaseUntil: { gt: now },
        },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          leaseUntil: null,
          leaseToken: null,
          lastError: null,
        },
      });
    } catch (error) {
      const now = await databaseTime(this.database);
      const delay = Math.min(1000 * 2 ** (job.attempts - 1), 60_000);
      const delivered = await this.database.simulatedEmail.findUnique({
        where: { eventKey: job.eventKey },
      });
      await this.database.notificationJob.updateMany({
        where: {
          id: job.id,
          status: 'PROCESSING',
          leaseToken: job.leaseToken,
          leaseUntil: { gt: now },
        },
        data: {
          status: delivered
            ? 'COMPLETED'
            : job.attempts >= job.maxAttempts
              ? 'FAILED'
              : 'PENDING',
          completedAt: delivered ? now : null,
          nextAttemptAt: new Date(now.getTime() + delay),
          leaseUntil: null,
          leaseToken: null,
          lastError: delivered
            ? null
            : (error instanceof Error
                ? error.message
                : 'Email delivery failed'
              ).slice(0, 1000),
        },
      });
    }
    return true;
  }
}
