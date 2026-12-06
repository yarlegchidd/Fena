import { Module } from '@nestjs/common';
import { ApplicationConfigModule } from '../config/application-config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { WorkerService } from './worker.service.js';
import { ExpirationService } from './expiration.service.js';
import { EmailSimulator } from '../notifications/email-simulator.service.js';
import { NotificationProcessor } from '../notifications/notification-processor.service.js';

@Module({
  imports: [ApplicationConfigModule, DatabaseModule],
  providers: [
    WorkerService,
    ExpirationService,
    EmailSimulator,
    NotificationProcessor,
  ],
})
export class WorkerModule {}
