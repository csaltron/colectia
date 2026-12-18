import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { courseCreationAccess, CourseCreationDenialMessage, type CourseCreationAccess, type CreatorGrantSource } from '@colectia/domain';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Db = PrismaService | Prisma.TransactionClient;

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

  listGrants() {
    return this.prisma.courseCreatorGrant.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'desc' } });
  }

  async grant(by: { id: string }, input: { email: string; maxGroups: number | null; note?: string }) {
    return this.prisma.serializable(async (tx) => {
      const existing = await tx.courseCreatorGrant.findFirst({ where: { email: input.email, revokedAt: null } });
      if (existing) throw new ConflictException('Ese correo ya tiene permiso. Revócalo primero para cambiar el tope.');
      return tx.courseCreatorGrant.create({
        data: { email: input.email, maxGroups: input.maxGroups, note: input.note, source: 'manual', grantedById: by.id },
      });
    });
  }

  async revoke(id: string) {
    const res = await this.prisma.courseCreatorGrant.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (res.count === 0) throw new NotFoundException('Permiso no encontrado.');
  }
}
