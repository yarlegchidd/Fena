import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { NotificationProcessor } from '../notifications/notification-processor.service.js';
import { ExpirationService } from './expiration.service.js';

@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WorkerService.name);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private stopping = false;

  constructor(
    private readonly expiration: ExpirationService,
    private readonly notifications: NotificationProcessor,
  ) {}

  onApplicationBootstrap(): void {
    this.logger.log(
      'Worker ready; processing expiration and confirmation jobs',
    );
    this.startCycle();
  }

  private startCycle(): void {
    this.running = this.processBatch()
      .catch((error: unknown) => {
        this.logger.error(
          'Worker cycle failed',
          error instanceof Error ? error.stack : undefined,
        );
      })
      .finally(() => {
        if (!this.stopping)
          this.timer = setTimeout(() => this.startCycle(), 1000);
      });
  }

  private async processBatch(): Promise<void> {
    await this.expiration.processBatch();
    for (let i = 0; i < 20 && !this.stopping; i++) {
      if (!(await this.notifications.processOne())) break;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.running;
    this.logger.log('Worker stopped');
  }
}
