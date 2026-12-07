import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { ApplicationConfigModule } from '../config/application-config.module.js';
import type { Environment } from '../config/environment.js';

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ApplicationConfigModule],
      inject: [ConfigService],
      useFactory: (
        config: ConfigService<Environment, true>,
      ): ThrottlerModuleOptions => ({
        throttlers: [
          {
            limit: config.get('EMAIL_RATE_LIMIT_MAX_REQUESTS', { infer: true }),
            ttl:
              config.get('EMAIL_RATE_LIMIT_WINDOW_SECONDS', { infer: true }) *
              1000,
          },
        ],
        generateKey: (_context, tracker, name) =>
          createHash('sha256')
            .update(`customer-email:${name}:${tracker}`)
            .digest('hex'),
        errorMessage: 'Too many requests. Please try again later.',
      }),
    }),
  ],
})
export class RateLimitingModule {}
