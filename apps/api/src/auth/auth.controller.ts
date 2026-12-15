import { Body, Controller, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Limit } from '../common/rate-limit.guard.js';
import { parseBody } from '../common/zod.js';
import { AuthService } from './auth.service.js';
import { CurrentUser, SESSION_COOKIE, SessionGuard, type AuthUser } from './session.guard.js';

export function setSessionCookie(res: Response, session: { sessionToken: string; expiresAt: Date }) {
  res.cookie(SESSION_COOKIE, session.sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: session.expiresAt,
    domain: process.env.COOKIE_DOMAIN,
  });
}

const requestSchema = z.object({ email: z.email().toLowerCase() });
const verifySchema = z.object({ token: z.string().min(20) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('request')
  @HttpCode(202)
  @Limit({ bucket: 'auth.request', max: 10, windowMs: 15 * 60 * 1000 })
  async request(@Body() body: unknown) {
    const { email } = parseBody(requestSchema, body);
    await this.auth.requestLogin(email);
    return { message: 'Si el correo es válido, recibirás un enlace para ingresar.' };
  }

  @Post('verify')
  @HttpCode(204)
  @Limit({ bucket: 'auth.verify', max: 30, windowMs: 15 * 60 * 1000 })
  async verify(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { token } = parseBody(verifySchema, body);
    setSessionCookie(res, await this.auth.verifyLogin(token));
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
