import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../config/environment.js';
import { databaseTime } from '../database/database-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { NotificationJob } from '../generated/prisma/client.js';
import { confirmationEmail } from './confirmation-email.js';

@Injectable()
export class EmailSimulator {
  constructor(
    private readonly database: PrismaService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async deliver(job: NotificationJob): Promise<boolean> {
    return this.database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "NotificationJob" WHERE "id" = ${job.id} FOR UPDATE`;
      const now = await databaseTime(tx);
      const owned = await tx.notificationJob.findFirst({
        where: {
          id: job.id,
          status: 'PROCESSING',
          leaseToken: job.leaseToken,
          leaseUntil: { gt: now },
        },
      });
      if (!owned) return false;
      if (
        await tx.simulatedEmail.findUnique({
          where: { eventKey: job.eventKey },
        })
      )
        return true;
      if (
        job.attempts <=
        this.config.get('EMAIL_SIMULATED_FAILURES', { infer: true })
      )
        throw new Error('Simulated temporary email delivery failure');
      const message = confirmationEmail(job.orderId, job.payload);
      await tx.simulatedEmail.create({
        data: { eventKey: job.eventKey, ...message },
      });
      return true;
    });
  }
}
