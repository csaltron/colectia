import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, Logger, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';

export interface RateLimit {
  /** Nombre del cubo, para que cada endpoint cuente por separado. */
  bucket: string;
  max: number;
  windowMs: number;
}

const RATE_LIMIT = 'rateLimit';
export const Limit = (limit: RateLimit) => SetMetadata(RATE_LIMIT, limit);

/** Solo pruebas e2e: los archivos corren en paralelo desde la misma IP. Nunca en producción. */
function rateLimitDisabled(): boolean {
  return process.env.RATE_LIMIT_DISABLED === 'true' && process.env.NODE_ENV !== 'production';
}

/** Cada cuánto, como máximo, una instancia borra contadores vencidos. */
const SWEEP_EVERY_MS = 10 * 60 * 1000;

/**
 * Límite por IP guardado en Postgres. Un solo UPSERT atómico por solicitud: si la ventana
 * venció, el contador vuelve a 1; si no, suma 1. Así el límite sobrevive a los
 * redespliegues y es el mismo para todas las instancias. Solo aplica a los endpoints
 * marcados con @Limit (públicos o sensibles), no a cada solicitud de la app.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name);
  private lastSweep = 0;

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const limit = this.reflector.get<RateLimit | undefined>(RATE_LIMIT, context.getHandler());
    if (!limit || rateLimitDisabled()) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const key = `${limit.bucket}:${req.ip ?? 'unknown'}`;
    const now = new Date();
    const resetAt = new Date(now.getTime() + limit.windowMs);

    const rows = await this.prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "RateLimitHit" ("key", "count", "resetAt") VALUES (${key}, 1, ${resetAt})
      ON CONFLICT ("key") DO UPDATE SET
        "count"   = CASE WHEN "RateLimitHit"."resetAt" <= ${now} THEN 1 ELSE "RateLimitHit"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimitHit"."resetAt" <= ${now} THEN ${resetAt} ELSE "RateLimitHit"."resetAt" END
      RETURNING "count"`;

    this.maybeSweep(now);
    if (rows[0].count > limit.max) {
      throw new HttpException('Demasiados intentos. Espera unos minutos y vuelve a intentar.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  /** Limpieza ocasional, fuera del camino de la respuesta. */
  private maybeSweep(now: Date) {
    if (now.getTime() - this.lastSweep < SWEEP_EVERY_MS) return;
    this.lastSweep = now.getTime();
    this.prisma.rateLimitHit
      .deleteMany({ where: { resetAt: { lt: now } } })
      .catch((e: unknown) => this.logger.warn(`No se pudieron limpiar contadores vencidos: ${String(e)}`));
  }
}
