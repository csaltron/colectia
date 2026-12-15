import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { DomainErrorFilter } from './common/domain-error.filter.js';

// Carga apps/api/.env en desarrollo (en producción las variables vienen del entorno).
if (existsSync('.env')) process.loadEnvFile('.env');

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalFilters(new DomainErrorFilter());
  app.enableCors({ origin: process.env.WEB_URL ?? 'http://localhost:3001', credentials: true });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
