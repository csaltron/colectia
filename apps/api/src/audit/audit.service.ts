import { Injectable } from '@nestjs/common';
import { auditActionLabel, auditActionsIn, AUDIT_ACTIONS, DELETED_PERSON_LABEL, describeAuditChange, formatClp, type AuditCategory } from '@colectia/domain';
import { PrismaService } from '../prisma/prisma.service.js';
import { DELETED_ACTOR_ID } from '../privacy/privacy.service.js';
import { SUPPORT_ACTOR_ID } from '../platform/platform.service.js';

type Json = Record<string, unknown> | null;
const VIEWS = auditActionsIn('views');

export interface Person {
  id: string;
  name: string | null;
  email: string | null;
}
/** Una cuenta eliminada conserva solo su id: se muestra sin nombre ni correo. */
const person = (u: Person & { deletedAt: Date | null }): Person =>
  u.deletedAt ? { id: u.id, name: DELETED_PERSON_LABEL, email: null } : { id: u.id, name: u.name, email: u.email };

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Entradas más recientes primero, de a una página. Sin categoría se muestran los cambios;
   * las consultas de comprobantes solo con su filtro, para no tapar lo importante.
   */
  async list(groupId: string, q: { category?: AuditCategory; actorId?: string; cursor?: string; limit: number }) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        groupId,
        action: q.category ? { in: auditActionsIn(q.category) } : { notIn: VIEWS },
        ...(q.actorId ? { actorId: q.actorId } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, q.limit);
    const [actors, subjects] = await Promise.all([this.actors(page.map((r) => r.actorId)), this.subjects(page)]);
    return {
      entries: page.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        action: r.action,
        label: auditActionLabel(r.action),
        category: AUDIT_ACTIONS[r.action]?.category ?? null,
        actor: actors.get(r.actorId) ?? { id: r.actorId, name: null, email: null },
        subject: subjects.get(`${r.entity}:${r.entityId}`) ?? null,
        details: describeAuditChange(r.action, r.before as Json, r.after as Json),
      })),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
      people: await this.people(groupId),
    };
  }

  private async actors(ids: string[]) {
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, email: true, deletedAt: true } });
    const map = new Map(users.map((u) => [u.id, person(u)]));
    // Acciones de soporte: el curso ve «Colectia», no a la persona que opera la plataforma.
    map.set(SUPPORT_ACTOR_ID, { id: SUPPORT_ACTOR_ID, name: 'Colectia', email: null });
    map.set(DELETED_ACTOR_ID, { id: DELETED_ACTOR_ID, name: DELETED_PERSON_LABEL, email: null });
    return map;
  }

  /** Personas que aparecen en la bitácora del curso, para el filtro "Quién". */
  private async people(groupId: string) {
    const ids = await this.prisma.auditLog.findMany({ where: { groupId }, distinct: ['actorId'], select: { actorId: true } });
    const rows = await this.prisma.user.findMany({
      where: { id: { in: ids.map((i) => i.actorId) } },
      select: { id: true, name: true, email: true, deletedAt: true },
      orderBy: { email: 'asc' },
    });
    const users = rows.map(person);
    if (ids.some((i) => i.actorId === SUPPORT_ACTOR_ID)) users.push({ id: SUPPORT_ACTOR_ID, name: 'Colectia', email: null });
    if (ids.some((i) => i.actorId === DELETED_ACTOR_ID)) users.push({ id: DELETED_ACTOR_ID, name: DELETED_PERSON_LABEL, email: null });
    return users;
  }

  /** Nombre legible de lo que cambió (movimiento, familia, actividad…), resuelto en lote por tipo. */
  private async subjects(rows: { entity: string; entityId: string }[]) {
    const ids = (entity: string) => [...new Set(rows.filter((r) => r.entity === entity).map((r) => r.entityId))];
    const out = new Map<string, string>();
    const put = (entity: string, id: string, text: string) => out.set(`${entity}:${id}`, text);
    const [movements, contributions, plans, reports, receipts, activities, families, memberships, invitations, periods, groups] = await Promise.all([
      this.prisma.movement.findMany({ where: { id: { in: ids('Movement') } }, select: { id: true, description: true, amount: true, type: true } }),
      this.prisma.contribution.findMany({ where: { id: { in: ids('Contribution') } }, select: { id: true, concept: true, family: { select: { displayName: true } } } }),
      this.prisma.contributionPlan.findMany({ where: { id: { in: ids('ContributionPlan') } }, select: { id: true, concept: true } }),
      this.prisma.paymentReport.findMany({ where: { id: { in: ids('PaymentReport') } }, select: { id: true, contribution: { select: { concept: true } }, family: { select: { displayName: true } } } }),
      this.prisma.receipt.findMany({ where: { id: { in: ids('Receipt') } }, select: { id: true, fileName: true, movement: { select: { description: true } } } }),
      this.prisma.activity.findMany({ where: { id: { in: ids('Activity') } }, select: { id: true, name: true } }),
      this.prisma.family.findMany({ where: { id: { in: ids('Family') } }, select: { id: true, displayName: true } }),
      this.prisma.membership.findMany({ where: { id: { in: ids('Membership') } }, select: { id: true, user: { select: { name: true, email: true, deletedAt: true } } } }),
      this.prisma.invitation.findMany({ where: { id: { in: ids('Invitation') } }, select: { id: true, email: true } }),
      this.prisma.period.findMany({ where: { id: { in: ids('Period') } }, select: { id: true, year: true } }),
      this.prisma.group.findMany({ where: { id: { in: ids('Group') } }, select: { id: true, name: true } }),
    ]);
    for (const m of movements) put('Movement', m.id, `${m.description} (${m.type === 'INCOME' ? '+' : '−'}${formatClp(m.amount)})`);
    for (const c of contributions) put('Contribution', c.id, `${c.concept} · ${c.family.displayName}`);
    for (const p of plans) put('ContributionPlan', p.id, p.concept);
    for (const r of reports) put('PaymentReport', r.id, `${r.contribution.concept} · ${r.family.displayName}`);
    for (const r of receipts) put('Receipt', r.id, `${r.fileName} · ${r.movement.description}`);
    for (const a of activities) put('Activity', a.id, a.name);
    for (const f of families) put('Family', f.id, f.displayName);
    for (const m of memberships) put('Membership', m.id, m.user.deletedAt ? DELETED_PERSON_LABEL : m.user.name ? `${m.user.name} (${m.user.email})` : m.user.email);
    for (const i of invitations) put('Invitation', i.id, i.email);
    for (const p of periods) put('Period', p.id, `Período ${p.year}`);
    for (const g of groups) put('Group', g.id, g.name);
    return out;
  }
}
