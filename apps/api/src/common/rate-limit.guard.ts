import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

export interface RateLimit {
  /** Nombre del cubo, para que cada endpoint cuente por separado. */
  bucket: string;
  max: number;
  windowMs: number;
}

const RATE_LIMIT = 'rateLimit';
export const Limit = (limit: RateLimit) => SetMetadata(RATE_LIMIT, limit);

/**
 * Límite por IP en memoria, por instancia. Es una primera barrera contra abuso de los
 * endpoints públicos; el límite por correo en AuthService es el que vale entre instancias.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const limit = this.reflector.get<RateLimit | undefined>(RATE_LIMIT, context.getHandler());
    if (!limit) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const key = `${limit.bucket}:${req.ip ?? 'unknown'}`;
    const now = Date.now();
    if (this.hits.size > 10_000) this.sweep(now);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + limit.windowMs });
      return true;
    }
    entry.count += 1;
    if (entry.count > limit.max) {
      throw new HttpException('Demasiados intentos. Espera unos minutos y vuelve a intentar.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }

  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
