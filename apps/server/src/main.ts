import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import type { Environment } from './config/environment.js';
import { configureApp } from './http/configure-app.js';
import { configureSwagger } from './common/docs/swagger.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  const config = app.get(ConfigService<Environment, true>);
  if (config.get('NODE_ENV', { infer: true }) !== 'production') {
    configureSwagger(app);
  }
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
