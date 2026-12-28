import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  accountDeletionBlocker,
  assertDeletionConfirmation,
  DELETED_EMAIL_LABEL,
  DELETED_FILE_LABEL,
  DELETED_TEXT_LABEL,
  isOverridable,
  MONEY_AUDIT_ACTIONS,
  nameReplacer,
  pendingAmount,
  retiredFamilyName,
  scrubJson,
  type AccountDeletionBlocker,
} from '@colectia/domain';
import { Prisma } from '../generated/prisma/client.js';
import { Mailer } from '../mail/mailer.js';
import { accountDeletedEmail } from '../mail/templates.js';
import { platformAdmins } from '../platform/platform.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReceiptStorage } from '../storage/storage.js';

/** Actor de lo que hizo un apoderado por una familia cuyos datos se eliminaron. No es un usuario. */
export const DELETED_ACTOR_ID = 'eliminado';

/** Inicio fijo de la descripción de un pago informado; lo que sigue es la nota del apoderado. */
const REPORT_DESCRIPTION = 'Pago informado por apoderado';

type Tx = Prisma.TransactionClient;
type LogRule = { text: (s: string) => string; clear?: Record<string, string> };
type AuditRow = { id: string; entity: string; entityId: string; before: Prisma.JsonValue; after: Prisma.JsonValue };

/**
 * Eliminación de datos personales. Nunca toca montos, fechas, cuotas ni el estado de los
 * movimientos: reemplaza lo que identifica a una persona o familia y borra sus comprobantes.
 * Es la única excepción a que la bitácora sea de solo inserción: cambia el dato personal
 * dentro de la entrada, nunca la entrada, su fecha ni su acción.
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger('Privacy');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ReceiptStorage,
    private readonly mailer: Mailer,
  ) {}

  async accountBlockers(user: { id: string; email: string }, db: Tx | PrismaService = this.prisma): Promise<AccountDeletionBlocker[]> {
    const out: AccountDeletionBlocker[] = [];
    if (platformAdmins().has(user.email.toLowerCase())) out.push(accountDeletionBlocker('PLATFORM_ADMIN'));

    const adminOf = await db.membership.findMany({ where: { userId: user.id, role: 'ADMIN', status: 'ACTIVE' }, select: { groupId: true, group: { select: { name: true } } } });
    for (const m of adminOf) {
      const others = await db.membership.count({ where: { groupId: m.groupId, role: 'ADMIN', status: 'ACTIVE', userId: { not: user.id } } });
      if (others === 0) out.push(accountDeletionBlocker('LAST_ADMIN', m.group.name));
    }

    const pending = await db.paymentReport.findMany({
      where: { createdById: user.id, status: 'PENDING' },
      select: { period: { select: { group: { select: { name: true } } } } },
    });
    for (const name of new Set(pending.map((p) => p.period.group.name))) out.push(accountDeletionBlocker('PENDING_REPORT', name));

    const open = await db.$queryRaw<{ name: string; year: number }[]>`
      SELECT DISTINCT g."name", p."year"
      FROM "AuditLog" a
      JOIN "Period" p ON p."groupId" = a."groupId" AND p."status" = 'OPEN' AND a."createdAt" >= p."createdAt"
      JOIN "Group" g ON g."id" = a."groupId"
      WHERE a."actorId" = ${user.id} AND a."action" = ANY(${[...MONEY_AUDIT_ACTIONS]}::text[])
      ORDER BY g."name", p."year"`;
    for (const o of open) out.push(accountDeletionBlocker('OPEN_PERIOD_MONEY', `${o.name} ${o.year}`));
    return out;
  }

  /**
   * Elimina una cuenta. La fila de User queda sin nombre ni correo, porque sus acciones en la
   * bitácora y los movimientos apuntan a ese id. El correo queda libre para registrarse de nuevo.
   */
  async deleteAccount(userId: string, support?: { by: string; reason: string; override: boolean }): Promise<void> {
    const email = await this.locked(async (tx) => {
      const adminOf = await tx.membership.findMany({ where: { userId, role: 'ADMIN', status: 'ACTIVE' }, select: { groupId: true } });
      await this.lockGroups(tx, adminOf.map((m) => m.groupId));
      const user = await tx.user.findFirst({ where: { id: userId, deletedAt: null } });
      if (!user) throw new NotFoundException('Cuenta no encontrada o ya eliminada.');
      const blockers = (await this.accountBlockers(user, tx)).filter((b) => !(support?.override && isOverridable(b)));
      if (blockers.length > 0) throw new ConflictException(blockers.map((b) => b.message).join(' '));

      const now = new Date();
      const memberships = await tx.membership.findMany({ where: { userId }, select: { groupId: true }, distinct: ['groupId'] });
      await this.purgeReports(tx, { createdById: userId }, now);

      const isEmail = { equals: user.email, mode: 'insensitive' as const };
      await tx.invitation.updateMany({ where: { email: isEmail, acceptedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } });
      await tx.invitation.updateMany({ where: { email: isEmail }, data: { email: DELETED_EMAIL_LABEL } });
      await tx.courseCreatorGrant.updateMany({ where: { email: isEmail, revokedAt: null }, data: { revokedAt: now } });
      await tx.courseCreatorGrant.updateMany({ where: { email: isEmail }, data: { email: DELETED_EMAIL_LABEL, note: null } });
      await tx.loginToken.deleteMany({ where: { email: isEmail } });
      await tx.session.deleteMany({ where: { userId } });
      await tx.membership.updateMany({ where: { userId }, data: { status: 'REMOVED' } });

      const sameEmail = (s: string) => (s.toLowerCase() === user.email.toLowerCase() ? DELETED_EMAIL_LABEL : s);
      const logs = await tx.$queryRaw<AuditRow[]>`
        SELECT "id", "entity", "entityId", "before", "after" FROM "AuditLog"
        WHERE strpos(lower(coalesce("before"::text, '') || ' ' || coalesce("after"::text, '')), lower(${user.email})) > 0`;
      await this.rewriteLogs(tx, logs, () => ({ text: sameEmail }));

      const inReason = nameReplacer([user.email, user.name ?? ''], DELETED_TEXT_LABEL);
      const platformLogs = await tx.$queryRaw<{ id: string; actorEmail: string; reason: string | null; data: Prisma.JsonValue }[]>`
        SELECT "id", "actorEmail", "reason", "data" FROM "PlatformAuditLog"
        WHERE strpos(lower("actorEmail" || ' ' || coalesce("reason", '') || ' ' || coalesce("data"::text, '')), lower(${user.email})) > 0`;
      for (const l of platformLogs) {
        await tx.platformAuditLog.update({
          where: { id: l.id },
          data: {
            actorEmail: sameEmail(l.actorEmail),
            reason: l.reason === null ? null : inReason(l.reason),
            data: l.data === null ? undefined : (scrubJson(l.data, sameEmail) as Prisma.InputJsonValue),
          },
        });
      }

      await tx.user.update({ where: { id: userId }, data: { email: `eliminada+${userId}@colectia.invalid`, name: null, preferences: {}, deletedAt: now } });
      for (const m of memberships) {
        await tx.auditLog.create({ data: { groupId: m.groupId, actorId: userId, action: 'account.delete', entity: 'User', entityId: userId } });
      }
      await tx.platformAuditLog.create({
        data: { actorEmail: support?.by ?? DELETED_EMAIL_LABEL, action: 'account.delete', reason: support?.reason, data: { userId, override: support?.override ?? false } },
      });
      return user.email;
    });

    // Con este registro se repite la eliminación si algún día se restaura un respaldo anterior (docs/soporte.md).
    this.logger.log(`account.delete user=${userId}`);
    await this.flushFileDeletions();
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/ayuda/eliminar-datos`;
    await this.mailer.send(accountDeletedEmail(email, link)).catch((e: Error) => this.logger.error(`Constancia de eliminación no enviada: ${e.message}`));
  }

  /**
   * Elimina los datos de una familia que ya no participa. Exige que esté desactivada y sin
   * deuda en períodos abiertos, para que nadie borre una deuda junto con el nombre.
   */
  async anonymizeFamily(groupId: string, actorId: string, familyId: string, confirmation: string | null) {
    const displayName = await this.locked(async (tx) => {
      await this.lockGroups(tx, [groupId]);
      const family = await tx.family.findFirst({ where: { id: familyId, groupId } });
      if (!family) throw new NotFoundException('Familia no encontrada.');
      if (family.anonymizedAt) throw new ConflictException('Los datos de esta familia ya se eliminaron.');
      if (confirmation !== null) assertDeletionConfirmation(confirmation, family.displayName);
      if (family.active) throw new ConflictException('Primero desactiva la familia.');

      const contributions = await tx.contribution.findMany({
        where: { familyId },
        include: { period: { select: { status: true } }, payments: { select: { id: true, amount: true, status: true } }, paymentReports: { select: { id: true, status: true } } },
      });
      if (contributions.some((c) => c.paymentReports.some((r) => r.status === 'PENDING'))) {
        throw new ConflictException('La familia tiene un pago informado por revisar. Apruébalo o recházalo antes.');
      }
      const unpaid = contributions.filter((c) => c.period.status === 'OPEN' && !c.voided && !c.exempt && pendingAmount(c, c.payments) > 0);
      if (unpaid.length > 0) {
        throw new ConflictException(`La familia tiene ${unpaid.length} cuota(s) pendientes en un período abierto. Anúlalas o exímelas antes.`);
      }

      const now = new Date();
      const newName = retiredFamilyName((await tx.family.count({ where: { groupId, anonymizedAt: { not: null } } })) + 1);

      // Nombres que tuvo esta familia, salvo los que hoy usa otra; los de las demás no se tocan.
      const others = (await tx.family.findMany({ where: { groupId, id: { not: familyId } }, select: { displayName: true } })).map((f) => f.displayName);
      const ownLogs = await tx.auditLog.findMany({ where: { groupId, entity: 'Family', entityId: familyId }, select: { before: true, after: true } });
      const pastNames = ownLogs.flatMap((l) => [l.before, l.after]).flatMap((j) => {
        const name = (j as { displayName?: unknown } | null)?.displayName;
        return typeof name === 'string' ? [name] : [];
      });
      const taken = new Set(others.map((n) => n.toLowerCase()));
      const names = [...new Set([family.displayName, ...pastNames])].filter((n) => !taken.has(n.toLowerCase()));
      const text = nameReplacer(names, newName, others);

      // Comprobantes de sus pagos: los que informó el apoderado y los que adjuntó tesorería.
      const reportIds = contributions.flatMap((c) => c.paymentReports.map((r) => r.id));
      const paymentIds = contributions.flatMap((c) => c.payments.map((p) => p.id));
      await this.purgeReports(tx, { familyId }, now);
      const receipts = await tx.receipt.findMany({ where: { movementId: { in: paymentIds }, purgedAt: null }, select: { id: true, storageKey: true } });
      await this.queueFiles(tx, receipts);
      await tx.receipt.updateMany({ where: { id: { in: receipts.map((r) => r.id) } }, data: { fileName: DELETED_FILE_LABEL, purgedAt: now } });

      // Apoderados e invitaciones: se corta el vínculo entre la persona y la familia.
      const members = await tx.membership.findMany({ where: { familyId }, select: { id: true, userId: true } });
      const invitations = await tx.invitation.findMany({ where: { familyId }, select: { id: true } });
      const inviteIds = invitations.map((i) => i.id);
      await tx.membership.updateMany({ where: { familyId, role: 'GUARDIAN' }, data: { status: 'REMOVED' } });
      await tx.membership.updateMany({ where: { familyId }, data: { familyId: null } });
      await tx.invitation.updateMany({ where: { familyId, acceptedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } });
      await tx.invitation.updateMany({ where: { familyId }, data: { email: DELETED_EMAIL_LABEL, familyId: null } });
      await tx.paymentReport.updateMany({ where: { familyId }, data: { createdById: DELETED_ACTOR_ID } });
      await tx.auditLog.updateMany({
        where: { entity: 'PaymentReport', entityId: { in: reportIds }, action: { in: ['payment-report.create', 'payment-report.view'] }, actorId: { in: members.map((m) => m.userId) } },
        data: { actorId: DELETED_ACTOR_ID },
      });

      // Motivos de exención o anulación: pueden contar la situación económica o de salud de la familia.
      await tx.contribution.updateMany({ where: { familyId, exemptReason: { not: null } }, data: { exemptReason: DELETED_TEXT_LABEL } });
      await tx.contribution.updateMany({ where: { familyId, voidReason: { not: null } }, data: { voidReason: DELETED_TEXT_LABEL } });

      const mentions = names.flatMap((n) => [
        { description: { contains: n, mode: 'insensitive' as const } },
        { voidReason: { contains: n, mode: 'insensitive' as const } },
      ]);
      const movements = await tx.movement.findMany({ where: { period: { groupId }, OR: mentions }, select: { id: true, description: true, voidReason: true } });
      for (const m of movements) {
        await tx.movement.update({ where: { id: m.id }, data: { description: text(m.description), voidReason: m.voidReason === null ? null : text(m.voidReason) } });
      }

      const contributionIds = new Set(contributions.map((c) => c.id));
      const linked = new Set([...members.map((m) => m.id), ...inviteIds]);
      const receiptIds = new Set(receipts.map((r) => r.id));
      const logs = await tx.$queryRaw<AuditRow[]>`
        SELECT "id", "entity", "entityId", "before", "after" FROM "AuditLog"
        WHERE "groupId" = ${groupId} AND (
          "entityId" = ANY(${[familyId, ...contributionIds, ...linked, ...receiptIds]}::text[])
          OR EXISTS (
            SELECT 1 FROM unnest(${names}::text[]) AS n
            WHERE strpos(lower(coalesce("before"::text, '') || ' ' || coalesce("after"::text, '')), lower(n)) > 0
          )
        )`;
      await this.rewriteLogs(tx, logs, (l): LogRule => {
        if (l.entity === 'Family' && l.entityId === familyId) return { text, clear: { displayName: newName } };
        if (contributionIds.has(l.entityId)) return { text, clear: { exemptReason: DELETED_TEXT_LABEL, voidReason: DELETED_TEXT_LABEL, reason: DELETED_TEXT_LABEL } };
        if (linked.has(l.entityId)) return { text, clear: { email: DELETED_EMAIL_LABEL, familyId: DELETED_TEXT_LABEL } };
        if (receiptIds.has(l.entityId)) return { text, clear: { fileName: DELETED_FILE_LABEL } };
        return { text };
      });

      await tx.family.update({ where: { id: familyId }, data: { displayName: newName, anonymizedAt: now } });
      await tx.auditLog.create({ data: { groupId, actorId, action: 'family.anonymize', entity: 'Family', entityId: familyId } });
      return newName;
    });

    this.logger.log(`family.anonymize family=${familyId}`);
    await this.flushFileDeletions();
    return { id: familyId, displayName };
  }

  /**
   * Transacción normal, no serializable: recorre la bitácora completa, y con ese aislamiento
   * chocaría con cualquier pago registrado al mismo tiempo. Lo que no puede cruzarse (último
   * administrador, número de familia retirada) se protege con lockGroups.
   */
  private locked<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn, { maxWait: 10_000, timeout: 60_000 });
  }

  /**
   * Bloquea los cursos hasta el fin de la transacción. Es un UPDATE sin cambios y no un FOR UPDATE
   * para que quitar un miembro o cambiar un rol a la vez (GroupsService, serializable) falle y se
   * reintente con los datos nuevos, en vez de contar un administrador que ya no está.
   */
  private async lockGroups(tx: Tx, groupIds: string[]) {
    for (const id of [...new Set(groupIds)].sort()) await tx.$executeRaw`UPDATE "Group" SET "name" = "name" WHERE "id" = ${id}`;
  }

  /** Borra los archivos anotados. Si el almacenamiento falla, quedan anotados para la próxima vez. */
  async flushFileDeletions(): Promise<void> {
    for (const { storageKey } of await this.prisma.fileDeletion.findMany({ orderBy: { createdAt: 'asc' }, take: 500 })) {
      try {
        await this.storage.delete(storageKey);
        await this.prisma.fileDeletion.deleteMany({ where: { storageKey } });
      } catch (e) {
        this.logger.error(`No se pudo borrar un comprobante, se reintentará: ${(e as Error).message}`);
      }
    }
  }

  private async queueFiles(tx: Tx, files: { storageKey: string }[]) {
    await tx.fileDeletion.createMany({ data: files.map((f) => ({ storageKey: f.storageKey })), skipDuplicates: true });
  }

  /** Pagos informados: se va el archivo, la nota y el motivo de rechazo; quedan monto, fecha y estado. */
  private async purgeReports(tx: Tx, where: Prisma.PaymentReportWhereInput, now: Date) {
    const reports = await tx.paymentReport.findMany({ where: { ...where, purgedAt: null }, select: { id: true, storageKey: true, movementId: true } });
    if (reports.length === 0) return;
    const ids = reports.map((r) => r.id);
    const movementIds = reports.flatMap((r) => (r.movementId ? [r.movementId] : []));
    await this.queueFiles(tx, reports);
    await tx.paymentReport.updateMany({ where: { id: { in: ids } }, data: { note: null, fileName: DELETED_FILE_LABEL, purgedAt: now } });
    await tx.paymentReport.updateMany({ where: { id: { in: ids }, rejectReason: { not: null } }, data: { rejectReason: DELETED_TEXT_LABEL } });
    // Al aprobar, la nota del apoderado se copió a la descripción del movimiento.
    await tx.movement.updateMany({ where: { id: { in: movementIds }, description: { startsWith: `${REPORT_DESCRIPTION}: ` } }, data: { description: REPORT_DESCRIPTION } });
    const logs = await tx.auditLog.findMany({
      where: { OR: [{ entity: 'PaymentReport', entityId: { in: ids } }, { entity: 'Movement', entityId: { in: movementIds } }] },
      select: { id: true, entity: true, entityId: true, before: true, after: true },
    });
    const text = (s: string) => (s.startsWith(`${REPORT_DESCRIPTION}: `) ? REPORT_DESCRIPTION : s);
    await this.rewriteLogs(tx, logs, (l) => ({ text, clear: l.entity === 'PaymentReport' ? { reason: DELETED_TEXT_LABEL } : undefined }));
  }

  private async rewriteLogs(tx: Tx, logs: AuditRow[], rule: (l: AuditRow) => LogRule) {
    for (const l of logs) {
      const { text, clear } = rule(l);
      const before = scrubJson(l.before, text, clear) as Prisma.InputJsonValue | null;
      const after = scrubJson(l.after, text, clear) as Prisma.InputJsonValue | null;
      if (JSON.stringify([before, after]) === JSON.stringify([l.before, l.after])) continue;
      await tx.auditLog.update({ where: { id: l.id }, data: { before: before ?? undefined, after: after ?? undefined } });
    }
  }
}
