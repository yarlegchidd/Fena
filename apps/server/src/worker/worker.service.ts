import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WorkerService.name);
  private heartbeat: ReturnType<typeof setInterval> | undefined;

  onApplicationBootstrap(): void {
    this.logger.log('Worker ready; no job handlers registered');
    this.heartbeat = setInterval(() => {
      this.logger.debug('Worker is idle; no job handlers registered');
    }, 60_000);
  }

  onModuleDestroy(): void {
    clearInterval(this.heartbeat);
    this.logger.log('Worker stopped');
  }
}
