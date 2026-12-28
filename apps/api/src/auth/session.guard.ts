import { LEGAL_ACCEPTANCE_REQUIRED, readUserPreferences, type LegalDocument, type UserPreferences } from '@colectia/domain';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';
import { ALLOW_WITHOUT_ACCEPTANCE, legalStatus } from './legal.js';

export const SESSION_COOKIE = 'colectia_session';

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  preferences: UserPreferences;
  /** Textos legales vigentes que aún no acepta. */
  pendingLegal: { document: LegalDocument; renewal: boolean }[];
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = await this.auth.userFromSession(readCookie(req, SESSION_COOKIE));
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar.');
    const pendingLegal = legalStatus(user);
    if (pendingLegal.length > 0 && !this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_ACCEPTANCE, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ code: LEGAL_ACCEPTANCE_REQUIRED, message: 'Para continuar, acepta los textos legales vigentes en Colectia.' });
    }
    req.user = { id: user.id, email: user.email, name: user.name, preferences: readUserPreferences(user.preferences), pendingLegal };
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
