import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { readUserPreferences, type LegalAcceptance, type UserPreferences } from '@colectia/domain';
import { Mailer } from '../mail/mailer.js';
import { loginEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { acceptedVersionsSelect, recordLegalAcceptance } from './legal.js';
import { hashToken, newToken } from './tokens.js';

const LOGIN_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Máximo de enlaces por correo dentro de la ventana de vigencia (evita usar Colectia para enviar spam). */
const MAX_LINKS_PER_WINDOW = 5;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  /**
   * Crea un enlace mágico. Responde igual exista o no el correo, para no filtrar usuarios.
   * Si viene `name` (registro), se guarda con el enlace y se aplica a la cuenta al ingresar, solo si aún no tiene nombre.
   */
  async requestLogin(email: string, name?: string): Promise<void> {
    const recent = await this.prisma.loginToken.count({
      where: { email, createdAt: { gt: new Date(Date.now() - LOGIN_TTL_MS) } },
    });
    if (recent >= MAX_LINKS_PER_WINDOW) {
      this.logger.warn(`Límite de enlaces alcanzado para un correo (${recent} en 15 min)`);
      return;
    }
    const token = newToken();
    await this.prisma.loginToken.create({
      data: { email, name, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LOGIN_TTL_MS) },
    });
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/auth/verify?token=${token}`;
    await this.mailer.send(loginEmail(email, link));
  }

  /** Consume el enlace (un solo uso) y crea una sesión. Devuelve el token de sesión. */
  async verifyLogin(token: string): Promise<{ sessionToken: string; expiresAt: Date }> {
    const record = await this.prisma.loginToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.consumedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException('El enlace no es válido o expiró.');
    }
    let userId = '';
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.loginToken.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) throw new UnauthorizedException('El enlace ya fue usado.');
      const user = await tx.user.upsert({
        where: { email: record.email },
        update: {},
        create: { email: record.email, name: record.name },
      });
      if (record.name && !user.name) await tx.user.update({ where: { id: user.id }, data: { name: record.name } });
      userId = user.id;
    });
    return this.createSession(userId);
  }

  async createSession(userId: string): Promise<{ sessionToken: string; expiresAt: Date }> {
    const sessionToken = newToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.prisma.session.create({ data: { userId, tokenHash: hashToken(sessionToken), expiresAt } });
    return { sessionToken, expiresAt };
  }

  async endSession(sessionToken: string | undefined): Promise<void> {
    if (!sessionToken) return;
    await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(sessionToken) } });
  }

  async userFromSession(sessionToken: string | undefined) {
    if (!sessionToken) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(sessionToken) },
      include: { user: { include: acceptedVersionsSelect } },
    });
    if (!session || session.expiresAt < new Date()) return null;
    return session.user;
  }

  async acceptLegal(userId: string, accepted: LegalAcceptance): Promise<void> {
    await this.prisma.$transaction((tx) => recordLegalAcceptance(tx, userId, accepted));
  }

  async updateName(userId: string, name: string) {
    const u = await this.prisma.user.update({ where: { id: userId }, data: { name }, select: { id: true, email: true, name: true, preferences: true } });
    return { ...u, preferences: readUserPreferences(u.preferences) };
  }

  /** Mezcla las preferencias recibidas con las guardadas. No es un dato del curso: no va a la bitácora. */
  async updatePreferences(userId: string, patch: UserPreferences) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { preferences: true } });
      const preferences = { ...readUserPreferences(current.preferences), ...patch };
      await tx.user.update({ where: { id: userId }, data: { preferences } });
      return preferences;
    });
  }
}
