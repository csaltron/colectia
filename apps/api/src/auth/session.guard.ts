import { readUserPreferences, type UserPreferences } from '@colectia/domain';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service.js';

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
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = await this.auth.userFromSession(readCookie(req, SESSION_COOKIE));
    if (!user) throw new UnauthorizedException('Inicia sesión para continuar.');
    req.user = { id: user.id, email: user.email, name: user.name, preferences: readUserPreferences(user.preferences) };
    return true;
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
