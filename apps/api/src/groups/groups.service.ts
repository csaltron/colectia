import { ConflictException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { familyKey, parseFamilyImport, PRIVACY_POLICY_VERSION, type CreateGroupInput, type Role } from '@colectia/domain';
import { readTable } from './family-import.js';
import { hashToken, newToken } from '../auth/tokens.js';
import { Mailer } from '../mail/mailer.js';
import { invitationEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';

const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** Categorías del PRD (sección 5.3), precargadas en cada curso nuevo. */
export const DEFAULT_CATEGORIES = {
  INCOME: ['Cuotas', 'Aportes extraordinarios', 'Donaciones', 'Actividades de recaudación', 'Otros ingresos'],
  EXPENSE: ['Actividades', 'Celebraciones', 'Materiales', 'Transporte', 'Alimentación', 'Regalos', 'Otros gastos'],
} as const;

@Injectable()
export class GroupsService {

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  /** Crea organización, establecimiento, curso y primer período; quien lo crea queda como administrador. */
  async createGroup(userId: string, input: CreateGroupInput) {
    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({ data: { name: input.schoolName } });
      const school = await tx.school.create({ data: { organizationId: org.id, name: input.schoolName, commune: input.commune } });
      const group = await tx.group.create({ data: { schoolId: school.id, name: input.groupName } });
      const period = await tx.period.create({ data: { groupId: group.id, year: input.year, openingBalance: input.openingBalance } });
      await tx.membership.create({ data: { userId, groupId: group.id, role: 'ADMIN' } });
      for (const type of ['INCOME', 'EXPENSE'] as const) {
        await tx.category.createMany({ data: DEFAULT_CATEGORIES[type].map((name) => ({ groupId: group.id, type, name })) });
      }
      await tx.auditLog.create({ data: { groupId: group.id, actorId: userId, action: 'group.create', entity: 'Group', entityId: group.id, after: input } });
      return { groupId: group.id, periodId: period.id };
    });
  }

  async createPeriod(groupId: string, userId: string, year: number, openingBalance: number) {
    const exists = await this.prisma.period.findUnique({ where: { groupId_year: { groupId, year } } });
    if (exists) throw new ConflictException(`Ya existe el período ${year}.`);
    const period = await this.prisma.period.create({ data: { groupId, year, openingBalance } });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'period.create', entity: 'Period', entityId: period.id, after: { year, openingBalance } } });
    return period;
  }

  async createFamily(groupId: string, userId: string, displayName: string) {
    const family = await this.prisma.family.create({ data: { groupId, displayName } });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'family.create', entity: 'Family', entityId: family.id, after: { displayName } } });
    return family;
  }

  async setFamilyActive(groupId: string, userId: string, familyId: string, active: boolean) {
    const family = await this.prisma.family.findFirst({ where: { id: familyId, groupId } });
    if (!family) throw new NotFoundException('Familia no encontrada.');
    await this.prisma.family.update({ where: { id: familyId }, data: { active } });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: active ? 'family.activate' : 'family.deactivate', entity: 'Family', entityId: familyId } });
  }

  /**
   * Importa familias desde una planilla. Con dryRun solo devuelve la vista previa.
   * Las familias que ya existen (mismo nombre sin importar mayúsculas ni tildes) se omiten.
   * Con invite, cada fila con correo recibe una invitación como apoderado de su familia.
   */
  async importFamilies(groupId: string, userId: string, buffer: Buffer, opts: { dryRun: boolean; invite: boolean }) {
    const { rows, errors } = parseFamilyImport(await readTable(buffer));
    const existing = await this.prisma.family.findMany({ where: { groupId }, select: { id: true, displayName: true } });
    const byKey = new Map(existing.map((f) => [familyKey(f.displayName), f.id]));
    const pendingInvites = new Set(
      (await this.prisma.invitation.findMany({ where: { groupId, acceptedAt: null, expiresAt: { gt: new Date() } }, select: { email: true } })).map((i) => i.email),
    );

    const preview = rows.map((r) => ({ ...r, action: byKey.has(familyKey(r.displayName)) ? ('skip' as const) : ('create' as const) }));
    if (opts.dryRun) return { dryRun: true, rows: preview, errors, created: 0, invited: 0 };

    let created = 0;
    let invited = 0;
    for (const r of preview) {
      let familyId = byKey.get(familyKey(r.displayName));
      if (!familyId) {
        familyId = (await this.createFamily(groupId, userId, r.displayName)).id;
        byKey.set(familyKey(r.displayName), familyId);
        created += 1;
      }
      if (opts.invite && r.email && !pendingInvites.has(r.email)) {
        await this.invite(groupId, userId, r.email, 'GUARDIAN', familyId);
        pendingInvites.add(r.email);
        invited += 1;
      }
    }
    await this.prisma.auditLog.create({
      data: { groupId, actorId: userId, action: 'family.import', entity: 'Group', entityId: groupId, after: { created, invited, rows: rows.length, errors: errors.length } },
    });
    return { dryRun: false, rows: preview, errors, created, invited };
  }

  /** Vista de administración: familias, miembros e invitaciones pendientes. */
  async overview(groupId: string) {
    const [families, memberships, invitations] = await Promise.all([
      this.prisma.family.findMany({ where: { groupId }, orderBy: { displayName: 'asc' } }),
      this.prisma.membership.findMany({
        where: { groupId, status: 'ACTIVE' },
        include: { user: { select: { email: true, name: true } }, family: { select: { displayName: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.invitation.findMany({
        where: { groupId, acceptedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, email: true, role: true, familyId: true, expiresAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { families, memberships, invitations };
  }

  /** Crea la invitación y la envía por correo. Fuera de producción también devuelve el enlace. */
  async invite(groupId: string, userId: string, email: string, role: Role, familyId?: string) {
    if (familyId) {
      const family = await this.prisma.family.findFirst({ where: { id: familyId, groupId } });
      if (!family) throw new NotFoundException('Familia no encontrada.');
    }
    const token = newToken();
    const invitation = await this.prisma.invitation.create({
      data: { groupId, email, role, familyId, tokenHash: hashToken(token), invitedById: userId, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
    });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'invitation.create', entity: 'Invitation', entityId: invitation.id, after: { email, role, familyId } } });
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/invitacion?token=${token}`;
    const group = await this.prisma.group.findUniqueOrThrow({ where: { id: groupId }, include: { school: { select: { name: true } } } });
    await this.mailer.send(invitationEmail(email, link, group.name, group.school.name));
    if (process.env.NODE_ENV !== 'production') return { id: invitation.id, devLink: link };
    return { id: invitation.id };
  }

  async previewInvitation(token: string) {
    const inv = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { group: { include: { school: { select: { name: true } } } } },
    });
    if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) throw new GoneException('La invitación no es válida o ya fue usada.');
    return { email: inv.email, role: inv.role, groupName: inv.group.name, schoolName: inv.group.school.name, policyVersion: PRIVACY_POLICY_VERSION };
  }

  /**
   * Acepta la invitación: el enlace llegó al correo invitado, así que prueba que la persona controla ese correo.
   * Registra el consentimiento (Ley 19.628 hoy; Ley 21.719 desde el 15-10-2027) y devuelve el usuario.
   */
  async acceptInvitation(token: string, name: string) {
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.invitation.findUnique({ where: { tokenHash: hashToken(token) } });
      if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) throw new GoneException('La invitación no es válida o ya fue usada.');
      const claimed = await tx.invitation.updateMany({ where: { id: inv.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count !== 1) throw new GoneException('La invitación ya fue usada.');

      const user = await tx.user.upsert({ where: { email: inv.email }, update: {}, create: { email: inv.email, name } });
      if (!user.name) await tx.user.update({ where: { id: user.id }, data: { name } });
      await tx.consent.upsert({
        where: { userId_policyVersion: { userId: user.id, policyVersion: PRIVACY_POLICY_VERSION } },
        update: {},
        create: { userId: user.id, policyVersion: PRIVACY_POLICY_VERSION },
      });
      await tx.membership.upsert({
        where: { userId_groupId_role: { userId: user.id, groupId: inv.groupId, role: inv.role } },
        update: { status: 'ACTIVE', familyId: inv.familyId },
        create: { userId: user.id, groupId: inv.groupId, role: inv.role, familyId: inv.familyId },
      });
      await tx.auditLog.create({ data: { groupId: inv.groupId, actorId: user.id, action: 'invitation.accept', entity: 'Invitation', entityId: inv.id } });
      return { userId: user.id, groupId: inv.groupId };
    });
  }
}
