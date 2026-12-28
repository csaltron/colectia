import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { legalAcceptanceSchema, updateProfileSchema, userPreferencesSchema } from '@colectia/domain';
import { Limit } from '../common/rate-limit.guard.js';
import { parseBody } from '../common/zod.js';
import { AuthService } from './auth.service.js';
import { AllowWithoutAcceptance } from './legal.js';
import { CurrentUser, readCookie, SESSION_COOKIE, SessionGuard, type AuthUser } from './session.guard.js';

export function setSessionCookie(res: Response, session: { sessionToken: string; expiresAt: Date }) {
  res.cookie(SESSION_COOKIE, session.sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: session.expiresAt,
    domain: process.env.COOKIE_DOMAIN,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', domain: process.env.COOKIE_DOMAIN });
}

const requestSchema = z.object({
  email: z.email().toLowerCase(),
  /** Solo al registrarse: nombre completo que se guarda en la cuenta nueva. */
  name: z.string().trim().min(2).max(120).optional(),
});
const verifySchema = z.object({ token: z.string().min(20) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('request')
  @HttpCode(202)
  @Limit({ bucket: 'auth.request', max: 10, windowMs: 15 * 60 * 1000 })
  async request(@Body() body: unknown) {
    const { email, name } = parseBody(requestSchema, body);
    await this.auth.requestLogin(email, name);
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
  @AllowWithoutAcceptance()
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** Acepta los textos legales vigentes, después de ingresar: así queda probado que fue la persona dueña del correo. */
  @Post('me/legal')
  @UseGuards(SessionGuard)
  @AllowWithoutAcceptance()
  @HttpCode(204)
  async acceptLegal(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    await this.auth.acceptLegal(user.id, parseBody(legalAcceptanceSchema, body));
  }

  /** Cambiar el nombre propio. Es el mismo en todos los cursos de la persona. */
  @Post('me')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async updateMe(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { name } = parseBody(updateProfileSchema, body);
    return this.auth.updateName(user.id, name);
  }

  /** Preferencias de interfaz de la cuenta, p. ej. { activitiesView: 'list' }. */
  @Post('me/preferences')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async updatePreferences(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.auth.updatePreferences(user.id, parseBody(userPreferencesSchema, body));
  }

  /** Cierra la sesión: borra la sesión del servidor y la cookie. */
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.endSession(readCookie(req, SESSION_COOKIE));
    clearSessionCookie(res);
  }
}
