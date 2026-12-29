import { Controller, Get, UseGuards } from '@nestjs/common';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Controller('me')
@UseGuards(SessionGuard)
export class AccessController {
  constructor(private readonly prisma: PrismaService) {}

  /** Cursos del usuario con sus roles y períodos, para la navegación. */
  @Get('groups')
  async groups(@CurrentUser() user: AuthUser) {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: user.id, status: 'ACTIVE' },
      include: {
        group: {
          include: { school: { select: { name: true } }, periods: { select: { id: true, year: true, status: true }, orderBy: { year: 'desc' } } },
        },
      },
    });
    const byGroup = new Map<string, { id: string; name: string; school: string; roles: string[]; periods: unknown[]; trialEndsAt?: Date; founder?: boolean }>();
    for (const m of memberships) {
      const g = byGroup.get(m.groupId) ?? { id: m.group.id, name: m.group.name, school: m.group.school.name, roles: [], periods: m.group.periods };
      g.roles.push(m.role);
      // La prueba y el plan los gestiona la administración del curso; al resto no le sirve.
      if (m.role === 'ADMIN') Object.assign(g, { trialEndsAt: m.group.trialEndsAt, founder: m.group.founder });
      byGroup.set(m.groupId, g);
    }
    return [...byGroup.values()];
  }
}
