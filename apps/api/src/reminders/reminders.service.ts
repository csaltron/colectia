import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  assertPeriodOpen,
  canRemindFamily,
  describeDue,
  formatClp,
  pendingAmount,
  REMINDER_MIN_DAYS_AUTO,
  REMINDER_MIN_DAYS_MANUAL,
  selectDueForReminder,
  todayInChile,
} from '@colectia/domain';
import { Mailer } from '../mail/mailer.js';
import { reminderEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';

export type ReminderTrigger = 'auto' | 'manual';

export interface ReminderRunResult {
  families: number;
  emails: number;
  /** Familias con deuda que no se recordaron: sin apoderado con correo o ya avisadas hace poco. */
  skipped: number;
}

@Injectable()
export class RemindersService {
  private readonly logger = new Logger('Reminders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  async settings(groupId: string) {
    const group = await this.prisma.group.findUnique({ where: { id: groupId }, select: { remindersEnabled: true } });
    if (!group) throw new NotFoundException('Curso no encontrado.');
    const last = await this.prisma.reminderLog.findFirst({ where: { groupId }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } });
    return { enabled: group.remindersEnabled, lastSentAt: last?.sentAt ?? null };
  }

  async setEnabled(groupId: string, actorId: string, enabled: boolean) {
    await this.prisma.group.update({ where: { id: groupId }, data: { remindersEnabled: enabled } });
    await this.prisma.auditLog.create({
      data: { groupId, actorId, action: enabled ? 'reminders.enable' : 'reminders.disable', entity: 'Group', entityId: groupId },
    });
    return this.settings(groupId);
  }

  /** Tarea diaria: todos los cursos con recordatorios activos y período abierto. */
  async runAll(now = new Date()): Promise<ReminderRunResult> {
    const periods = await this.prisma.period.findMany({
      where: { status: 'OPEN', group: { remindersEnabled: true } },
      select: { id: true, groupId: true },
    });
    const total: ReminderRunResult = { families: 0, emails: 0, skipped: 0 };
    for (const p of periods) {
      try {
        const r = await this.runForPeriod(p.groupId, p.id, 'auto', undefined, now);
        total.families += r.families;
        total.emails += r.emails;
        total.skipped += r.skipped;
      } catch (e) {
        // Un curso con problemas no debe frenar a los demás.
        this.logger.error(`Recordatorios del período ${p.id}: ${(e as Error).message}`);
      }
    }
    return total;
  }

  async runForPeriod(groupId: string, periodId: string, trigger: ReminderTrigger, actorId?: string, now = new Date()): Promise<ReminderRunResult> {
    const period = await this.prisma.period.findFirst({
      where: { id: periodId, groupId },
      include: { group: { select: { name: true } } },
    });
    if (!period) throw new NotFoundException('Período no encontrado.');
    assertPeriodOpen(period.status === 'CLOSED');

    const today = todayInChile(now);
    const contributions = await this.prisma.contribution.findMany({
      where: { periodId, voided: false, exempt: false, family: { active: true } },
      include: {
        family: {
          select: {
            id: true,
            displayName: true,
            memberships: { where: { role: 'GUARDIAN', status: 'ACTIVE' }, select: { user: { select: { email: true } } } },
          },
        },
        payments: { select: { amount: true, status: true } },
      },
    });

    const byFamily = new Map<string, { name: string; emails: string[]; items: { concept: string; dueDate: string; pending: number }[] }>();
    for (const c of contributions) {
      const pending = pendingAmount(c, c.payments);
      if (pending <= 0) continue;
      const entry = byFamily.get(c.familyId) ?? {
        name: c.family.displayName,
        emails: [...new Set(c.family.memberships.map((m) => m.user.email))],
        items: [],
      };
      entry.items.push({ concept: c.concept, dueDate: c.dueDate.toISOString().slice(0, 10), pending });
      byFamily.set(c.familyId, entry);
    }

    const minDays = trigger === 'auto' ? REMINDER_MIN_DAYS_AUTO : REMINDER_MIN_DAYS_MANUAL;
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/g/${groupId}/p/${periodId}`;
    const result: ReminderRunResult = { families: 0, emails: 0, skipped: 0 };

    for (const [familyId, f] of byFamily) {
      const due = selectDueForReminder(f.items, today);
      if (due.length === 0) continue;
      const last = await this.prisma.reminderLog.findFirst({ where: { familyId }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } });
      if (f.emails.length === 0 || !canRemindFamily(last?.sentAt, now, minDays)) {
        result.skipped += 1;
        continue;
      }
      const { lines, total } = describeDue(due, today);
      let sent = 0;
      for (const to of f.emails) {
        try {
          await this.mailer.send(reminderEmail(to, { familyName: f.name, groupName: period.group.name, lines, total: formatClp(total), link }));
          sent += 1;
        } catch (e) {
          this.logger.error(`No se pudo enviar recordatorio a la familia ${familyId}: ${(e as Error).message}`);
        }
      }
      if (sent === 0) {
        result.skipped += 1;
        continue;
      }
      await this.prisma.reminderLog.create({ data: { groupId, familyId, periodId, trigger, recipients: sent, total, sentAt: now } });
      result.families += 1;
      result.emails += sent;
    }

    if (actorId) {
      await this.prisma.auditLog.create({
        data: { groupId, actorId, action: 'reminders.send', entity: 'Period', entityId: periodId, after: { ...result } },
      });
    }
    return result;
  }
}
