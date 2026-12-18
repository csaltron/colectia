import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { DomainErrorFilter } from './common/domain-error.filter.js';
import { CloudLogger, useJsonLogs } from './common/cloud-logger.js';

// Carga apps/api/.env en desarrollo (en producción las variables vienen del entorno).
if (existsSync('.env')) process.loadEnvFile('.env');

if (process.env.NODE_ENV === 'production') {
  const missing = ['DATABASE_URL', 'WEB_URL'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
}

async function bootstrap() {
  const logger = useJsonLogs() ? new CloudLogger() : undefined;
  const app = await NestFactory.create<NestExpressApplication>(AppModule, logger ? { logger } : {});
  // Errores fuera de una solicitud (tareas en segundo plano): que queden en Error Reporting.
  const processLogger = new Logger('Process');
  process.on('unhandledRejection', (reason) => processLogger.error(reason instanceof Error ? reason : String(reason)));
  // Saltos de proxy confiables para leer la IP real (Cloud Run + proxy de la web = 2).
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 0));
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.useGlobalFilters(new DomainErrorFilter());
  app.enableCors({ origin: process.env.WEB_URL ?? 'http://localhost:3001', credentials: true });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
