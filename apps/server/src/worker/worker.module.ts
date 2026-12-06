import { Module } from '@nestjs/common';
import { ApplicationConfigModule } from '../config/application-config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { WorkerService } from './worker.service.js';

@Module({
  imports: [ApplicationConfigModule, DatabaseModule],
  providers: [WorkerService],
})
export class WorkerModule {}
