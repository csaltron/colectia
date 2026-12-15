import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { hashToken, newToken } from './tokens.js';

const LOGIN_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Crea un enlace mágico. Responde igual exista o no el correo, para no filtrar usuarios. */
  async requestLogin(email: string): Promise<void> {
    const token = newToken();
    await this.prisma.loginToken.create({
      data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LOGIN_TTL_MS) },
    });
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/auth/verify?token=${token}`;
    // TODO(semana 2): enviar por correo con el proveedor transaccional elegido.
    if (process.env.NODE_ENV !== 'production') this.logger.log(`Enlace de acceso para ${email}: ${link}`);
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
      const user = await tx.user.upsert({ where: { email: record.email }, update: {}, create: { email: record.email } });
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

  async userFromSession(sessionToken: string | undefined) {
    if (!sessionToken) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(sessionToken) },
      include: { user: true },
    });
    if (!session || session.expiresAt < new Date()) return null;
    return session.user;
  }
}
