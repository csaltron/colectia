import { ForbiddenException, Injectable } from '@nestjs/common';
import { assertCan, type Permission, type Role } from '@colectia/domain';
import { PrismaService } from '../prisma/prisma.service.js';

export interface GroupAccess {
  roles: Role[];
  /** Familias del usuario en el curso, para filtrar "mis aportes". */
  familyIds: string[];
}

/** Regla 7: cada endpoint resuelve los roles del usuario en el curso y verifica el permiso. */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async forGroup(userId: string, groupId: string): Promise<GroupAccess> {
    const memberships = await this.prisma.membership.findMany({
      where: { userId, groupId, status: 'ACTIVE' },
      select: { role: true, familyId: true },
    });
    if (memberships.length === 0) throw new ForbiddenException('No perteneces a este curso.');
    return {
      roles: memberships.map((m) => m.role),
      familyIds: memberships.flatMap((m) => (m.familyId ? [m.familyId] : [])),
    };
  }

  async require(userId: string, groupId: string, permission: Permission): Promise<GroupAccess> {
    const access = await this.forGroup(userId, groupId);
    assertCan(access.roles, permission);
    return access;
  }
}
