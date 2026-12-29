import { ConflictException, GoneException, HttpException, HttpStatus, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { familyKey, INVITATION_LIMITS, parseFamilyImport, trialEnd, type CreateGroupInput, type LegalAcceptance, type Role } from '@colectia/domain';
import { readTable } from './family-import.js';
import { recordLegalAcceptance } from '../auth/legal.js';
import { hashToken, newToken } from '../auth/tokens.js';
import { Mailer } from '../mail/mailer.js';
import { invitationEmail, inviterLabel } from '../mail/templates.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PlatformService, SUPPORT_ACTOR_ID } from '../platform/platform.service.js';

class InvitationLimitError extends HttpException {
  constructor(days: number, max: number) {
    super(
      `Llegaste al máximo de ${max} invitaciones en ${days === 1 ? '24 horas' : `${days} días`}. ${days === 1 ? 'Sigue mañana' : 'Sigue en unos días'} o escribe a contacto@colectia.cl si necesitas más.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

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
    private readonly platform: PlatformService,
  ) {}

  /**
   * Crea organización, establecimiento, curso y primer período; quien lo crea queda como administrador.
   * Quién puede: PlatformService.creationAccess. La prueba gratis corre desde ahora. El tope se revisa en la misma transacción, con un candado
   * por cuenta para que dos creaciones simultáneas no pasen el tope.
   */
  async createGroup(user: { id: string; email: string }, input: CreateGroupInput) {
    const userId = user.id;
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'group.create:' + userId}))`;
      await this.platform.assertCanCreateGroup(user, tx);
      const org = await tx.organization.create({ data: { name: input.schoolName } });
      const school = await tx.school.create({ data: { organizationId: org.id, name: input.schoolName, commune: input.commune } });
      const now = new Date();
      const group = await tx.group.create({ data: { schoolId: school.id, name: input.groupName, createdById: userId, createdAt: now, trialEndsAt: trialEnd(now) } });
      const period = await tx.period.create({ data: { groupId: group.id, year: input.year, openingBalance: input.openingBalance } });
      await tx.membership.create({ data: { userId, groupId: group.id, role: 'ADMIN' } });
      for (const type of ['INCOME', 'EXPENSE'] as const) {
        await tx.category.createMany({ data: DEFAULT_CATEGORIES[type].map((name) => ({ groupId: group.id, type, name })) });
      }
      await tx.auditLog.create({ data: { groupId: group.id, actorId: userId, action: 'group.create', entity: 'Group', entityId: group.id, after: input } });
      return { groupId: group.id, periodId: period.id };
    });
    await this.platform.notifyCourseCreated(user, input);
    return created;
  }

  async createPeriod(groupId: string, userId: string, year: number, openingBalance: number) {
    const exists = await this.prisma.period.findUnique({ where: { groupId_year: { groupId, year } } });
    if (exists) throw new ConflictException(`Ya existe el período ${year}.`);
    const period = await this.prisma.period.create({ data: { groupId, year, openingBalance } });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'period.create', entity: 'Period', entityId: period.id, after: { year, openingBalance } } });
    return period;
  }

  /** El nombre ya viene normalizado ("Familia Apellido Apellido"); aquí se evita repetirlo en el curso. */
  private async assertFamilyNameFree(groupId: string, displayName: string, exceptId?: string) {
    const others = await this.prisma.family.findMany({ where: { groupId, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { displayName: true } });
    if (others.some((f) => familyKey(f.displayName) === familyKey(displayName))) {
      throw new ConflictException(`Ya existe «${displayName}» en el curso. Agrega el segundo apellido o un nombre entre paréntesis, p. ej. «Castro (Cristian)».`);
    }
  }

  private assertFamilyNotAnonymized(family: { anonymizedAt: Date | null }) {
    if (family.anonymizedAt) throw new ConflictException('Los datos de esta familia se eliminaron. Si vuelve al curso, créala de nuevo.');
  }

  async createFamily(groupId: string, userId: string, displayName: string) {
    await this.assertFamilyNameFree(groupId, displayName);
    const family = await this.prisma.family.create({ data: { groupId, displayName } });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'family.create', entity: 'Family', entityId: family.id, after: { displayName } } });
    return family;
  }

  async renameFamily(groupId: string, userId: string, familyId: string, displayName: string) {
    const family = await this.prisma.family.findFirst({ where: { id: familyId, groupId } });
    if (!family) throw new NotFoundException('Familia no encontrada.');
    this.assertFamilyNotAnonymized(family);
    if (family.displayName === displayName) return family;
    await this.assertFamilyNameFree(groupId, displayName, familyId);
    const updated = await this.prisma.family.update({ where: { id: familyId }, data: { displayName } });
    await this.prisma.auditLog.create({
      data: { groupId, actorId: userId, action: 'family.rename', entity: 'Family', entityId: familyId, before: { displayName: family.displayName }, after: { displayName } },
    });
    return updated;
  }

  /** Cancela una invitación pendiente: el enlace deja de servir. */
  async revokeInvitation(groupId: string, userId: string, invitationId: string) {
    const inv = await this.prisma.invitation.findFirst({ where: { id: invitationId, groupId, acceptedAt: null } });
    if (!inv) throw new NotFoundException('Invitación no encontrada o ya aceptada.');
    await this.prisma.invitation.update({ where: { id: inv.id }, data: { expiresAt: new Date() } });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'invitation.revoke', entity: 'Invitation', entityId: inv.id, after: { email: inv.email, role: inv.role } } });
  }

  /** Nunca dejar el curso sin administrador activo. */
  private async assertNotLastAdmin(tx: Prisma.TransactionClient, groupId: string, membershipId: string) {
    // Se cruza con la eliminación de cuentas, que bloquea el curso (PrivacyService.lockGroups).
    await tx.$queryRaw`SELECT "id" FROM "Group" WHERE "id" = ${groupId} FOR UPDATE`;
    const others = await tx.membership.count({ where: { groupId, role: 'ADMIN', status: 'ACTIVE', id: { not: membershipId } } });
    if (others === 0) throw new ConflictException('El curso debe tener al menos un administrador. Asigna otro antes de hacer este cambio.');
  }

  /** Quita un rol a una persona en el curso. La fila queda como removida, para el historial. */
  async removeMembership(groupId: string, userId: string, membershipId: string) {
    return this.prisma.serializable(async (tx) => {
      const m = await tx.membership.findFirst({ where: { id: membershipId, groupId, status: 'ACTIVE' }, include: { user: { select: { email: true } } } });
      if (!m) throw new NotFoundException('Miembro no encontrado.');
      if (m.role === 'ADMIN') await this.assertNotLastAdmin(tx, groupId, m.id);
      await tx.membership.update({ where: { id: m.id }, data: { status: 'REMOVED' } });
      await tx.auditLog.create({
        data: { groupId, actorId: userId, action: 'membership.remove', entity: 'Membership', entityId: m.id, before: { role: m.role, email: m.user.email, familyId: m.familyId } },
      });
    });
  }

  /**
   * Cambia el rol de un miembro de la directiva (admin, tesorero o directiva). Un apoderado
   * está ligado a su familia, así que para darle otro rol se le invita con ese rol.
   */
  async changeRole(groupId: string, userId: string, membershipId: string, role: 'ADMIN' | 'TREASURER' | 'BOARD') {
    return this.prisma.serializable(async (tx) => {
      const m = await tx.membership.findFirst({ where: { id: membershipId, groupId, status: 'ACTIVE' } });
      if (!m) throw new NotFoundException('Miembro no encontrado.');
      if (m.role === 'GUARDIAN') {
        throw new UnprocessableEntityException('El rol de apoderado va ligado a su familia. Para darle otro rol, invítalo con ese rol.');
      }
      if (m.role === role) return m;
      if (m.role === 'ADMIN') await this.assertNotLastAdmin(tx, groupId, m.id);
      const existing = await tx.membership.findUnique({ where: { userId_groupId_role: { userId: m.userId, groupId, role } } });
      if (existing?.status === 'ACTIVE') throw new ConflictException('Esa persona ya tiene ese rol en el curso.');
      let result;
      if (existing) {
        // Ya tuvo ese rol antes: se reactiva esa fila y se retira la actual.
        result = await tx.membership.update({ where: { id: existing.id }, data: { status: 'ACTIVE', familyId: null } });
        await tx.membership.update({ where: { id: m.id }, data: { status: 'REMOVED' } });
      } else {
        result = await tx.membership.update({ where: { id: m.id }, data: { role } });
      }
      await tx.auditLog.create({
        data: { groupId, actorId: userId, action: 'membership.role', entity: 'Membership', entityId: result.id, before: { role: m.role }, after: { role } },
      });
      return result;
    });
  }

  async setFamilyActive(groupId: string, userId: string, familyId: string, active: boolean) {
    const family = await this.prisma.family.findFirst({ where: { id: familyId, groupId } });
    if (!family) throw new NotFoundException('Familia no encontrada.');
    this.assertFamilyNotAnonymized(family);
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
    if (opts.dryRun) return { dryRun: true, rows: preview, errors, created: 0, invited: 0, notInvited: 0 };

    let created = 0;
    let invited = 0;
    // Al llegar al tope de invitaciones, las familias se crean igual; sus invitaciones salen al importar de nuevo.
    let notInvited = 0;
    for (const r of preview) {
      let familyId = byKey.get(familyKey(r.displayName));
      if (!familyId) {
        familyId = (await this.createFamily(groupId, userId, r.displayName)).id;
        byKey.set(familyKey(r.displayName), familyId);
        created += 1;
      }
      if (opts.invite && r.email && !pendingInvites.has(r.email) && !(await this.guardianConflict(groupId, r.email, familyId))) {
        if (notInvited === 0) {
          try {
            await this.invite(groupId, userId, r.email, 'GUARDIAN', familyId);
            invited += 1;
          } catch (e) {
            if (!(e instanceof InvitationLimitError)) throw e;
            notInvited += 1;
          }
        } else {
          notInvited += 1;
        }
        pendingInvites.add(r.email);
      }
    }
    await this.prisma.auditLog.create({
      data: { groupId, actorId: userId, action: 'family.import', entity: 'Group', entityId: groupId, after: { created, invited, rows: rows.length, errors: errors.length } },
    });
    return { dryRun: false, rows: preview, errors, created, invited, notInvited };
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
      this.assertFamilyNotAnonymized(family);
    }
    if (role === 'GUARDIAN') {
      const conflict = await this.guardianConflict(groupId, email, familyId);
      if (conflict) throw new ConflictException(conflict);
    }
    const pending = await this.prisma.invitation.findFirst({ where: { groupId, email, role, acceptedAt: null, expiresAt: { gt: new Date() } } });
    if (pending) throw new ConflictException('Ya hay una invitación pendiente para ese correo con ese rol. Cancélala si necesitas enviar otra.');
    const token = newToken();
    const invitation = await this.prisma.$transaction(async (tx) => {
      if (userId !== SUPPORT_ACTOR_ID) await this.assertInvitationQuota(tx, groupId, userId);
      return tx.invitation.create({
        data: { groupId, email, role, familyId, tokenHash: hashToken(token), invitedById: userId, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
      });
    });
    await this.prisma.auditLog.create({ data: { groupId, actorId: userId, action: 'invitation.create', entity: 'Invitation', entityId: invitation.id, after: { email, role, familyId } } });
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/invitacion?token=${token}`;
    const group = await this.prisma.group.findUniqueOrThrow({ where: { id: groupId }, include: { school: { select: { name: true } } } });
    const inviter = await this.prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    await this.mailer.send(invitationEmail(email, link, group.name, group.school.name, inviter));
    if (process.env.NODE_ENV !== 'production') return { id: invitation.id, devLink: link };
    return { id: invitation.id };
  }

  /**
   * Tope de invitaciones por curso y por cuenta. Cuenta también las canceladas, porque su correo ya salió.
   * Los candados evitan que envíos simultáneos lo pasen; siempre en el mismo orden, para no bloquearse entre sí.
   */
  private async assertInvitationQuota(tx: Prisma.TransactionClient, groupId: string, userId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'invite.group:' + groupId}))`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'invite.user:' + userId}))`;
    for (const { days, max } of INVITATION_LIMITS) {
      const createdAt = { gt: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };
      const byGroup = await tx.invitation.count({ where: { groupId, invitedById: { not: SUPPORT_ACTOR_ID }, createdAt } });
      const byUser = await tx.invitation.count({ where: { invitedById: userId, createdAt } });
      if (Math.max(byGroup, byUser) >= max) throw new InvitationLimitError(days, max);
    }
  }

  /**
   * Un correo es apoderado de una sola familia por curso: la membresía es única por persona, curso y rol,
   * así que aceptar una segunda invitación movería al apoderado de familia sin avisar.
   * Devuelve el motivo del conflicto, o null si se puede invitar.
   */
  private async guardianConflict(groupId: string, email: string, familyId?: string): Promise<string | null> {
    const current = await this.prisma.membership.findFirst({
      where: { groupId, role: 'GUARDIAN', status: 'ACTIVE', user: { email } },
      include: { family: { select: { id: true, displayName: true } } },
    });
    if (!current) return null;
    if (current.familyId && current.familyId === familyId) return `${current.family?.displayName ?? 'La familia'} ya tiene a ese apoderado (${email}).`;
    return `${email} ya es apoderado de ${current.family?.displayName ?? 'otra familia'} en este curso. Por ahora un apoderado pertenece a una sola familia por curso.`;
  }

  async previewInvitation(token: string) {
    const inv = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { group: { include: { school: { select: { name: true } } } } },
    });
    if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) throw new GoneException('La invitación no es válida o ya fue usada.');
    const inviter = await this.prisma.user.findFirst({ where: { id: inv.invitedById, deletedAt: null }, select: { name: true, email: true } });
    return { email: inv.email, role: inv.role, groupName: inv.group.name, schoolName: inv.group.school.name, invitedBy: inviter && inviterLabel(inviter) };
  }

  /**
   * Acepta la invitación: el enlace llegó al correo invitado, así que prueba que la persona controla ese correo.
   * Registra la autorización de datos y la aceptación de los términos, y devuelve el usuario.
   */
  async acceptInvitation(token: string, name: string, accepted: LegalAcceptance) {
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.invitation.findUnique({ where: { tokenHash: hashToken(token) } });
      if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) throw new GoneException('La invitación no es válida o ya fue usada.');
      const claimed = await tx.invitation.updateMany({ where: { id: inv.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count !== 1) throw new GoneException('La invitación ya fue usada.');

      const user = await tx.user.upsert({ where: { email: inv.email }, update: {}, create: { email: inv.email, name } });
      if (!user.name) await tx.user.update({ where: { id: user.id }, data: { name } });
      await recordLegalAcceptance(tx, user.id, accepted);
      if (inv.role === 'GUARDIAN') {
        const current = await tx.membership.findUnique({
          where: { userId_groupId_role: { userId: user.id, groupId: inv.groupId, role: 'GUARDIAN' } },
          include: { family: { select: { displayName: true } } },
        });
        // Invitaciones antiguas a otra familia no deben mover al apoderado sin aviso.
        if (current?.status === 'ACTIVE' && current.familyId && current.familyId !== inv.familyId) {
          throw new ConflictException(`Ya eres apoderado de ${current.family?.displayName ?? 'otra familia'} en este curso. Pide al administrador que revise la invitación.`);
        }
      }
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
