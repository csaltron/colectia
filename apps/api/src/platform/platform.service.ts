import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { courseCreationAccess, CourseCreationDenialMessage, type CourseCreationAccess, type CreatorGrantSource } from '@colectia/domain';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Db = PrismaService | Prisma.TransactionClient;

/**
 * Actor de las acciones de soporte en la bitácora de un curso. No es un usuario: el curso
 * ve «Colectia», nunca el nombre de quien opera la plataforma (decisión de Carlos, M-41).
 */
export const SUPPORT_ACTOR_ID = 'colectia';

/** Correos con acceso de administración de la plataforma (no de un curso). */
export function platformAdmins(): Set<string> {
  return new Set(
    (process.env.PLATFORM_ADMINS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Solo desarrollo y pruebas: cualquiera crea cursos. Ignorado en producción. */
function creationOpen(): boolean {
  return process.env.COURSE_CREATION_OPEN === 'true' && process.env.NODE_ENV !== 'production';
}

@Injectable()
export class PlatformService implements OnModuleInit {
  private readonly logger = new Logger(PlatformService.name);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (platformAdmins().size === 0 && !creationOpen()) {
      this.logger.warn('PLATFORM_ADMINS está vacío: nadie puede crear cursos ni otorgar permisos.');
    }
  }

  isPlatformAdmin(email: string): boolean {
    return platformAdmins().has(email.toLowerCase());
  }

  assertPlatformAdmin(email: string) {
    if (!this.isPlatformAdmin(email)) throw new ForbiddenException('Solo la administración de Colectia puede hacer esto.');
  }

  async creationAccess(user: { id: string; email: string }, db: Db = this.prisma): Promise<CourseCreationAccess> {
    const createdGroups = await db.group.count({ where: { createdById: user.id } });
    if (creationOpen()) return { allowed: true, limit: null, used: createdGroups };
    const grant = await db.courseCreatorGrant.findFirst({ where: { email: user.email.toLowerCase(), revokedAt: null } });
    return courseCreationAccess({
      isPlatformAdmin: this.isPlatformAdmin(user.email),
      grant: grant && { maxGroups: grant.maxGroups, source: grant.source as CreatorGrantSource },
      createdGroups,
    });
  }

  /** Se llama dentro de la transacción que crea el curso, para que el tope no se cruce. */
  async assertCanCreateGroup(user: { id: string; email: string }, db: Db) {
    const access = await this.creationAccess(user, db);
    if (!access.allowed) throw new ForbiddenException(CourseCreationDenialMessage[access.reason!]);
  }

  /** Permisos vigentes con nombre, cursos creados y último ingreso de cada cuenta (M-37). */
  async listGrants() {
    const grants = await this.prisma.courseCreatorGrant.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'desc' } });
    const users = await this.prisma.user.findMany({
      where: { email: { in: grants.map((g) => g.email) } },
      select: {
        id: true,
        email: true,
        name: true,
        sessions: { select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    const counts = await this.prisma.group.groupBy({ by: ['createdById'], where: { createdById: { in: users.map((u) => u.id) } }, _count: true });
    const used = new Map(counts.map((c) => [c.createdById, c._count]));
    const byEmail = new Map(users.map((u) => [u.email, u]));
    return grants.map((g) => {
      const u = byEmail.get(g.email);
      return { ...g, name: u?.name ?? null, used: u ? (used.get(u.id) ?? 0) : 0, lastAccess: u?.sessions[0]?.createdAt ?? null };
    });
  }

  async grant(by: { id: string; email: string }, input: { email: string; maxGroups: number | null; note?: string }) {
    const grant = await this.prisma.serializable(async (tx) => {
      const existing = await tx.courseCreatorGrant.findFirst({ where: { email: input.email, revokedAt: null } });
      if (existing) throw new ConflictException('Ese correo ya tiene permiso. Revócalo primero para cambiar el tope.');
      return tx.courseCreatorGrant.create({
        data: { email: input.email, maxGroups: input.maxGroups, note: input.note, source: 'manual', grantedById: by.id },
      });
    });
    await this.record(by.email, 'creator.grant', { data: { email: input.email, maxGroups: input.maxGroups } });
    return grant;
  }

  async revoke(by: { email: string }, id: string) {
    const grant = await this.prisma.courseCreatorGrant.findFirst({ where: { id, revokedAt: null } });
    if (!grant) throw new NotFoundException('Permiso no encontrado.');
    await this.prisma.courseCreatorGrant.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.record(by.email, 'creator.revoke', { data: { email: grant.email } });
  }

  record(actorEmail: string, action: string, extra: { groupId?: string; reason?: string; data?: Prisma.InputJsonValue } = {}) {
    return this.prisma.platformAuditLog.create({ data: { actorEmail, action, ...extra } });
  }

  /**
   * Todos los cursos con datos de operación, para soporte. Nunca montos, movimientos,
   * saldos ni nombres de familias: solo conteos y quién administra.
   */
  async listGroups() {
    const groups = await this.prisma.group.findMany({
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        createdAt: true,
        createdById: true,
        school: { select: { name: true, commune: true } },
        periods: { select: { year: true, status: true }, orderBy: { year: 'desc' }, take: 1 },
        memberships: { where: { status: 'ACTIVE' }, select: { role: true, user: { select: { id: true, email: true, name: true } } } },
        _count: { select: { families: { where: { active: true } } } },
      },
    });
    const creatorIds = [...new Set(groups.map((g) => g.createdById).filter((id): id is string => !!id))];
    const creators = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: creatorIds }, deletedAt: null }, select: { id: true, email: true, name: true } })).map((u) => [u.id, u]),
    );
    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      school: g.school.name,
      commune: g.school.commune,
      createdAt: g.createdAt,
      creator: g.createdById ? (creators.get(g.createdById) ?? null) : null,
      admins: g.memberships.filter((m) => m.role === 'ADMIN').map((m) => ({ email: m.user.email, name: m.user.name })),
      members: new Set(g.memberships.map((m) => m.user.id)).size,
      families: g._count.families,
      period: g.periods[0] ?? null,
    }));
  }
}
