import { Injectable, NotFoundException } from '@nestjs/common';
import {
  assertAllocationsMatch,
  assertCanVoid,
  type ClosePeriodInput,
  assertDateInPeriod,
  assertPaymentAllowed,
  assertPeriodOpen,
  computeBalance,
  deriveContributionStatus,
  pendingAmount,
  summarizeActivityBudget,
  summarizeCollection,
  type CreateActivityInput,
  type CreateContributionPlanInput,
  type CreateMovementInput,
  type UpdateActivityInput,
} from '@colectia/domain';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Transacciones serializables: evitan que dos pagos simultáneos sobrepasen un aporte. */
export const SERIALIZABLE = { isolationLevel: Prisma.TransactionIsolationLevel.Serializable };

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async getPeriod(groupId: string, periodId: string) {
    const period = await this.prisma.period.findFirst({ where: { id: periodId, groupId } });
    if (!period) throw new NotFoundException('Período no encontrado.');
    return period;
  }

  /** Dashboard (PRD 5.6): saldo efectivo y recaudación, separados. */
  async summary(groupId: string, periodId: string) {
    const period = await this.getPeriod(groupId, periodId);
    const [movements, contributions] = await Promise.all([
      this.prisma.movement.findMany({ where: { periodId }, select: { type: true, amount: true, status: true } }),
      this.prisma.contribution.findMany({
        where: { periodId },
        select: { expectedAmount: true, exempt: true, voided: true, payments: { select: { amount: true, status: true } } },
      }),
    ]);
    return {
      period: { id: period.id, year: period.year, status: period.status },
      ...computeBalance(period.openingBalance, movements),
      collection: summarizeCollection(contributions.map((c) => ({ contribution: c, payments: c.payments }))),
    };
  }

  listCategories(groupId: string) {
    return this.prisma.category.findMany({
      where: { groupId, archived: false },
      select: { id: true, type: true, name: true },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
  }

  listFamilies(groupId: string) {
    return this.prisma.family.findMany({
      where: { groupId, active: true },
      select: { id: true, displayName: true },
      orderBy: { displayName: 'asc' },
    });
  }

  listMovements(periodId: string) {
    return this.prisma.movement.findMany({
      where: { periodId },
      orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
      include: {
        category: { select: { name: true } },
        activity: { select: { id: true, name: true } },
        receipts: { select: { id: true, fileName: true } },
        paymentReport: { select: { id: true } },
      },
    });
  }

  async createMovement(groupId: string, actorId: string, input: CreateMovementInput) {
    return this.prisma.$transaction((tx) => this.createMovementTx(tx, groupId, actorId, input), SERIALIZABLE);
  }

  /** Reglas de un movimiento nuevo, reutilizables dentro de otra transacción (p. ej. aprobar un pago informado). */
  async createMovementTx(tx: Prisma.TransactionClient, groupId: string, actorId: string, input: CreateMovementInput) {
    const period = await tx.period.findFirst({ where: { id: input.periodId, groupId } });
    if (!period) throw new NotFoundException('Período no encontrado.');
    assertPeriodOpen(period.status === 'CLOSED');
    assertDateInPeriod(input.occurredOn, period.year);

    if (input.contributionId) {
      const contribution = await tx.contribution.findFirst({
        where: { id: input.contributionId, periodId: period.id },
        include: { payments: { select: { amount: true, status: true } } },
      });
      if (!contribution) throw new NotFoundException('Aporte no encontrado.');
      assertPaymentAllowed(contribution, contribution.payments, input.amount);
    }
    if (input.activityId) {
      const activity = await tx.activity.findFirst({ where: { id: input.activityId, periodId: period.id } });
      if (!activity) throw new NotFoundException('Actividad no encontrada en este período.');
    }
    if (input.categoryId) {
      const category = await tx.category.findFirst({ where: { id: input.categoryId, groupId, type: input.type } });
      if (!category) throw new NotFoundException('Categoría no encontrada para este tipo de movimiento.');
    }

    const movement = await tx.movement.create({
      data: {
        periodId: period.id,
        type: input.type,
        amount: input.amount,
        occurredOn: new Date(input.occurredOn),
        description: input.description,
        categoryId: input.categoryId,
        contributionId: input.contributionId,
        activityId: input.activityId,
        createdById: actorId,
      },
    });
    await tx.auditLog.create({
      data: { groupId, actorId, action: 'movement.create', entity: 'Movement', entityId: movement.id, after: movement as unknown as Prisma.InputJsonValue },
    });
    return movement;
  }

  async voidMovement(groupId: string, actorId: string, movementId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const movement = await tx.movement.findFirst({
        where: { id: movementId, period: { groupId } },
        include: { period: { select: { status: true } } },
      });
      if (!movement) throw new NotFoundException('Movimiento no encontrado.');
      assertCanVoid({ status: movement.status, periodClosed: movement.period.status === 'CLOSED' }, reason);

      const voided = await tx.movement.update({
        where: { id: movement.id },
        data: { status: 'VOIDED', voidedById: actorId, voidedAt: new Date(), voidReason: reason.trim() },
      });
      await tx.auditLog.create({
        data: {
          groupId,
          actorId,
          action: 'movement.void',
          entity: 'Movement',
          entityId: movement.id,
          before: { status: movement.status },
          after: { status: voided.status, voidReason: voided.voidReason },
        },
      });
      return voided;
    }, SERIALIZABLE);
  }

  /** Crea un plan y genera un aporte por familia y vencimiento. */
  async createPlan(groupId: string, actorId: string, input: CreateContributionPlanInput) {
    return this.prisma.$transaction(async (tx) => {
      const period = await tx.period.findFirst({ where: { id: input.periodId, groupId } });
      if (!period) throw new NotFoundException('Período no encontrado.');
      assertPeriodOpen(period.status === 'CLOSED');

      const families = await tx.family.findMany({
        where: { groupId, active: true, ...(input.familyIds.length ? { id: { in: input.familyIds } } : {}) },
        select: { id: true },
      });
      const plan = await tx.contributionPlan.create({
        data: { periodId: period.id, concept: input.concept, kind: input.kind, amount: input.amount, createdById: actorId },
      });
      const rows = families.flatMap((f) =>
        input.dueDates.map((d) => ({
          periodId: period.id,
          planId: plan.id,
          familyId: f.id,
          concept: input.dueDates.length > 1 ? `${input.concept} (${d.slice(0, 7)})` : input.concept,
          expectedAmount: input.amount,
          dueDate: new Date(d),
        })),
      );
      await tx.contribution.createMany({ data: rows });
      await tx.auditLog.create({
        data: { groupId, actorId, action: 'plan.create', entity: 'ContributionPlan', entityId: plan.id, after: { ...input, generated: rows.length } },
      });
      return { plan, generated: rows.length };
    });
  }

  /** Aportes con estado derivado. familyIds limita al apoderado a los de su familia. */
  async listContributions(periodId: string, familyIds?: string[]) {
    const rows = await this.prisma.contribution.findMany({
      where: { periodId, ...(familyIds ? { familyId: { in: familyIds } } : {}) },
      orderBy: [{ dueDate: 'asc' }, { family: { displayName: 'asc' } }],
      include: { family: { select: { displayName: true } }, payments: { select: { amount: true, status: true, occurredOn: true } } },
    });
    return rows.map(({ payments, ...c }) => ({
      ...c,
      status: deriveContributionStatus(c, payments),
      pending: pendingAmount(c, payments),
      payments,
    }));
  }

  /** Actividades con presupuesto vs. ejecución (PRD 5.4 y 5.5). */
  async listActivities(periodId: string) {
    const rows = await this.prisma.activity.findMany({
      where: { periodId },
      orderBy: [{ date: 'asc' }, { name: 'asc' }],
      include: {
        movements: {
          select: { id: true, type: true, amount: true, status: true, occurredOn: true, description: true },
          orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }],
        },
      },
    });
    return rows.map(({ movements, ...a }) => ({ ...a, ...summarizeActivityBudget(a.budget, movements), movements }));
  }

  async createActivity(groupId: string, actorId: string, input: CreateActivityInput) {
    const period = await this.getPeriod(groupId, input.periodId);
    assertPeriodOpen(period.status === 'CLOSED');
    if (input.date) assertDateInPeriod(input.date, period.year);
    const activity = await this.prisma.activity.create({
      data: {
        periodId: period.id,
        name: input.name,
        description: input.description,
        date: input.date ? new Date(input.date) : undefined,
        budget: input.budget,
        ownerId: actorId,
      },
    });
    await this.prisma.auditLog.create({ data: { groupId, actorId, action: 'activity.create', entity: 'Activity', entityId: activity.id, after: input } });
    return activity;
  }

  /** Ajusta presupuesto y datos de una actividad. El dinero real entra y sale por movimientos asociados. */
  async updateActivity(groupId: string, actorId: string, activityId: string, input: UpdateActivityInput) {
    const activity = await this.prisma.activity.findFirst({ where: { id: activityId, period: { groupId } }, include: { period: true } });
    if (!activity) throw new NotFoundException('Actividad no encontrada.');
    assertPeriodOpen(activity.period.status === 'CLOSED');
    if (input.date) assertDateInPeriod(input.date, activity.period.year);
    const data = {
      name: input.name,
      description: input.description || null,
      date: input.date ? new Date(input.date) : null,
      budget: input.budget,
    };
    const updated = await this.prisma.activity.update({ where: { id: activityId }, data });
    await this.prisma.auditLog.create({
      data: {
        groupId,
        actorId,
        action: 'activity.update',
        entity: 'Activity',
        entityId: activityId,
        before: { name: activity.name, description: activity.description, date: activity.date?.toISOString().slice(0, 10) ?? null, budget: activity.budget },
        after: { ...input },
      },
    });
    return updated;
  }

  async setActivityStatus(groupId: string, actorId: string, activityId: string, status: 'PLANNED' | 'DONE' | 'CANCELLED') {
    const activity = await this.prisma.activity.findFirst({ where: { id: activityId, period: { groupId } }, include: { period: true } });
    if (!activity) throw new NotFoundException('Actividad no encontrada.');
    assertPeriodOpen(activity.period.status === 'CLOSED');
    await this.prisma.activity.update({ where: { id: activityId }, data: { status } });
    await this.prisma.auditLog.create({
      data: { groupId, actorId, action: 'activity.status', entity: 'Activity', entityId: activityId, before: { status: activity.status }, after: { status } },
    });
  }

  /**
   * Cierre del período (PRD 5.9): congela el período, registra saldo final y destino de excedentes.
   * Un traspaso crea (o suma al) fondo inicial del período siguiente.
   */
  async closePeriod(groupId: string, actorId: string, periodId: string, input: ClosePeriodInput) {
    return this.prisma.$transaction(async (tx) => {
      const period = await tx.period.findFirst({ where: { id: periodId, groupId } });
      if (!period) throw new NotFoundException('Período no encontrado.');
      assertPeriodOpen(period.status === 'CLOSED');
      const movements = await tx.movement.findMany({ where: { periodId }, select: { type: true, amount: true, status: true } });
      const { balance } = computeBalance(period.openingBalance, movements);
      assertAllocationsMatch(balance, input.allocations);

      const closure = await tx.periodClosure.create({
        data: {
          periodId,
          finalBalance: balance,
          closedById: actorId,
          notes: input.notes,
          allocations: { create: input.allocations.map((a) => ({ destination: a.destination, amount: a.amount, note: a.note })) },
        },
        include: { allocations: true },
      });
      await tx.period.update({ where: { id: periodId }, data: { status: 'CLOSED', closedAt: new Date() } });

      let nextPeriodId: string | undefined;
      const carry = input.allocations.find((a) => a.destination === 'CARRY_OVER');
      if (carry) {
        const next = await tx.period.upsert({
          where: { groupId_year: { groupId, year: period.year + 1 } },
          update: { openingBalance: { increment: carry.amount } },
          create: { groupId, year: period.year + 1, openingBalance: carry.amount },
        });
        nextPeriodId = next.id;
      }
      await tx.auditLog.create({
        data: { groupId, actorId, action: 'period.close', entity: 'Period', entityId: periodId, after: { finalBalance: balance, allocations: input.allocations, nextPeriodId } },
      });
      return { closure, nextPeriodId };
    }, SERIALIZABLE);
  }

  getClosure(periodId: string) {
    return this.prisma.periodClosure.findUnique({ where: { periodId }, include: { allocations: true } });
  }
}
