import { ApiTags } from '@nestjs/swagger';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

import {
  ApiLiveness,
  ApiReadiness,
} from './docs/health-endpoints.decorator.js';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly database: PrismaService) {}

  @Get('live')
  @ApiLiveness()
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiReadiness()
  async ready(): Promise<{ status: 'ok'; database: 'up' }> {
    try {
      await this.database.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up' };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
