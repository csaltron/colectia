import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  assertAllocationsMatch,
  assertCloseConfirmation,
  assertContributionCorrectable,
  DomainError,
  assertCanVoid,
  type ClosePeriodInput,
  assertDateInPeriod,
  assertPaymentAllowed,
  assertPeriodOpen,
  computeBalance,
  CONTRIBUTION_PAYMENT_LABEL,
  deriveContributionStatus,
  pendingAmount,
  summarizeActivityBudget,
  summarizeCollection,
  type CreateActivityInput,
  type AddPlanFamiliesInput,
  type CreateContributionPlanInput,
  type CreateMovementInput,
  type ExemptContributionInput,
  type ListMovementsInput,
  type MovementSort,
  type MovementType,
  type UpdateContributionInput,
  type UpdateActivityInput,
} from '@colectia/domain';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FileCleanupService } from '../storage/file-cleanup.service.js';

/** El id desempata: sin un orden total, un movimiento podría repetirse o faltar entre páginas. */
const MOVEMENT_ORDER: Record<MovementSort, Prisma.MovementOrderByWithRelationInput[]> = {
  'date-desc': [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  'date-asc': [{ occurredOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  'amount-desc': [{ amount: 'desc' }, { occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  'amount-asc': [{ amount: 'asc' }, { occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
};

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FileCleanupService,
  ) {}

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

  /**
   * Una página de los movimientos del período. `total` y `totals` consideran todos los que cumplen
   * el filtro, no solo la página. La familia de un pago se deriva de su cuota y solo se muestra
   * a quien ve los aportes de todas las familias (admin, tesorería, directiva); el apoderado
   * la ve solo en los pagos de su propia familia. Así nadie sabe quién pagó y quién no.
   */
  async listMovements(periodId: string, visibleFamilies: 'all' | string[], q: ListMovementsInput) {
    const where = this.movementsWhere(periodId, visibleFamilies, q);
    const [total, sums, filters] = await Promise.all([
      this.prisma.movement.count({ where }),
      this.prisma.movement.groupBy({ by: ['type'], where: { AND: [where, { status: 'CONFIRMED' }] }, _sum: { amount: true } }),
      this.movementFilterOptions(periodId, visibleFamilies),
    ]);
    // Una página que ya no existe (p. ej. un enlace antiguo) muestra la última.
    const page = Math.min(q.page, Math.max(1, Math.ceil(total / q.pageSize)));
    const rows = await this.prisma.movement.findMany({
      where,
      orderBy: MOVEMENT_ORDER[q.sort],
      skip: (page - 1) * q.pageSize,
      take: q.pageSize,
      include: {
        category: { select: { name: true } },
        activity: { select: { id: true, name: true } },
        receipts: { select: { id: true, fileName: true, purgedAt: true } },
        paymentReport: { select: { id: true, purgedAt: true } },
        contribution: { select: { familyId: true, family: { select: { id: true, displayName: true } } } },
      },
    });
    const sumOf = (type: MovementType) => sums.find((x) => x.type === type)?._sum.amount ?? 0;
    return {
      items: rows.map(({ contribution, ...m }) => {
        const family = contribution?.family ?? null;
        const visible = family && (visibleFamilies === 'all' || visibleFamilies.includes(family.id));
        return { ...m, family: visible ? family : null };
      }),
      page,
      pageSize: q.pageSize,
      total,
      totals: { income: sumOf('INCOME'), expense: sumOf('EXPENSE') },
      filters,
    };
  }

  private movementsWhere(periodId: string, visibleFamilies: 'all' | string[], q: ListMovementsInput): Prisma.MovementWhereInput {
    const and: Prisma.MovementWhereInput[] = [{ periodId }];
    if (q.type) and.push({ type: q.type });
    if (q.month) {
      const [year, month] = q.month.split('-').map(Number);
      and.push({ occurredOn: { gte: new Date(Date.UTC(year, month - 1, 1)), lt: new Date(Date.UTC(year, month, 1)) } });
    }
    if (q.since) and.push({ occurredOn: { gte: new Date(q.since) } });
    if (q.category) {
      const named: Prisma.MovementWhereInput = { category: { name: q.category } };
      and.push(q.category === CONTRIBUTION_PAYMENT_LABEL ? { OR: [{ categoryId: null }, named] } : named);
    }
    if (q.activity) and.push({ activityId: q.activity === 'any' ? { not: null } : q.activity });
    if (q.family) {
      // Filtrar por una familia ajena revelaría sus pagos: para quien no la ve, no hay resultados.
      const allowed = visibleFamilies === 'all' || visibleFamilies.includes(q.family);
      and.push({ contribution: { familyId: { in: allowed ? [q.family] : [] } } });
    }
    return { AND: and };
  }

  /** Opciones de los filtros: solo valores con movimientos en el período, sin importar el filtro activo. */
  private async movementFilterOptions(periodId: string, visibleFamilies: 'all' | string[]) {
    const [dates, uncategorized, categories, activities, families] = await Promise.all([
      this.prisma.movement.groupBy({ by: ['occurredOn'], where: { periodId } }),
      this.prisma.movement.findFirst({ where: { periodId, categoryId: null }, select: { id: true } }),
      this.prisma.category.findMany({ where: { movements: { some: { periodId } } }, select: { name: true } }),
      this.prisma.activity.findMany({ where: { movements: { some: { periodId } } }, select: { id: true, name: true } }),
      this.prisma.family.findMany({
        where: {
          contributions: { some: { payments: { some: { periodId } } } },
          ...(visibleFamilies === 'all' ? {} : { id: { in: visibleFamilies } }),
        },
        select: { id: true, displayName: true },
      }),
    ]);
    const names = categories.map((c) => c.name);
    if (uncategorized) names.push(CONTRIBUTION_PAYMENT_LABEL);
    return {
      months: [...new Set(dates.map((d) => d.occurredOn.toISOString().slice(0, 7)))].sort().reverse(),
      categories: [...new Set(names)].sort((a, b) => a.localeCompare(b, 'es')),
      activities: activities.sort((a, b) => a.name.localeCompare(b.name, 'es')),
      families: families.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es')),
    };
  }

  async createMovement(groupId: string, actorId: string, input: CreateMovementInput) {
    return this.prisma.serializable((tx) => this.createMovementTx(tx, groupId, actorId, input));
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
    return this.prisma.serializable(async (tx) => {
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
    });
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

  /**
   * Cuotas que componen un cobro, deducidas de sus cuotas vigentes: una por concepto, con el
   * vencimiento y monto que tiene la mayoría de las familias (descarta correcciones puntuales).
   */
  private planInstallments(plan: { amount: number }, contributions: { concept: string; dueDate: Date; expectedAmount: number; voided: boolean }[]) {
    // En empate decide `prefer`, no el orden en que la base devuelve las filas.
    const mode = <T>(values: T[], prefer: (a: T, b: T) => number) => {
      const counts = new Map<T, number>();
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1] || prefer(a[0], b[0]))[0][0];
    };
    const byConcept = new Map<string, { dueDate: string; amount: number }[]>();
    for (const c of contributions.filter((x) => !x.voided)) {
      const list = byConcept.get(c.concept) ?? [];
      list.push({ dueDate: c.dueDate.toISOString().slice(0, 10), amount: c.expectedAmount });
      byConcept.set(c.concept, list);
    }
    return [...byConcept.entries()]
      .map(([concept, rows]) => ({
        concept,
        dueDate: mode(rows.map((r) => r.dueDate), (a, b) => b.localeCompare(a)), // la más tardía
        amount: rows.length ? mode(rows.map((r) => r.amount), (a, b) => Number(b === plan.amount) - Number(a === plan.amount) || a - b) : plan.amount,
      }))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  private async planWithFamilies(tx: Prisma.TransactionClient, groupId: string, planId: string) {
    const plan = await tx.contributionPlan.findFirst({
      where: { id: planId, period: { groupId } },
      include: {
        period: { select: { id: true, status: true } },
        contributions: { select: { familyId: true, concept: true, dueDate: true, expectedAmount: true, voided: true } },
      },
    });
    if (!plan) throw new NotFoundException('Cobro no encontrado.');
    const installments = this.planInstallments(plan, plan.contributions);
    const families = await tx.family.findMany({ where: { groupId, active: true }, orderBy: { displayName: 'asc' }, select: { id: true, displayName: true } });
    const has = new Set(plan.contributions.filter((c) => !c.voided).map((c) => `${c.familyId}|${c.concept}`));
    const missing = families
      .map((f) => ({ ...f, missingDueDates: installments.filter((i) => !has.has(`${f.id}|${i.concept}`)).map((i) => i.dueDate) }))
      .filter((f) => f.missingDueDates.length > 0);
    return { plan, installments, missing };
  }

  /** Familias activas a las que les faltan cuotas de un cobro, y las cuotas que se les pueden asignar. */
  async planMissingFamilies(groupId: string, planId: string) {
    const { installments, missing } = await this.planWithFamilies(this.prisma, groupId, planId);
    return { installments, families: missing };
  }

  /**
   * Cobros del período con cuotas por vencer que les faltan a familias activas. Se usa para
   * avisar, al crear o importar familias, a qué cobros hay que sumarlas.
   */
  async plansMissingFamilies(groupId: string, periodId: string) {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Santiago' });
    const plans = await this.prisma.contributionPlan.findMany({ where: { periodId, period: { groupId, status: { not: 'CLOSED' } } }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    const out: { planId: string; concept: string; families: { id: string; displayName: string }[] }[] = [];
    for (const { id } of plans) {
      const { plan, missing } = await this.planWithFamilies(this.prisma, groupId, id);
      const families = missing.filter((f) => f.missingDueDates.some((d) => d >= today)).map(({ id: fid, displayName }) => ({ id: fid, displayName }));
      if (families.length > 0) out.push({ planId: plan.id, concept: plan.concept, families });
    }
    return out;
  }

  /**
   * Sumar familias a un cobro ya creado, p. ej. una familia que llegó después. Solo genera las
   * cuotas elegidas que la familia aún no tiene: repetir la operación no duplica nada.
   */
  async addPlanFamilies(groupId: string, actorId: string, planId: string, input: AddPlanFamiliesInput) {
    return this.prisma.serializable(async (tx) => {
      const { plan, installments, missing } = await this.planWithFamilies(tx, groupId, planId);
      assertPeriodOpen(plan.period.status === 'CLOSED');
      if (installments.length === 0) throw new DomainError('ALREADY_VOIDED', 'El cobro está anulado.');
      const chosen = installments.filter((i) => input.dueDates.includes(i.dueDate));
      if (chosen.length !== new Set(input.dueDates).size) throw new BadRequestException('Algún vencimiento no pertenece a este cobro.');
      const byId = new Map(missing.map((f) => [f.id, f]));
      const unknown = input.familyIds.filter((id) => !byId.has(id));
      if (unknown.length > 0) throw new BadRequestException('Alguna familia no existe, está inactiva o ya tiene todas las cuotas de este cobro.');
      const rows = input.familyIds.flatMap((familyId) =>
        chosen
          .filter((i) => byId.get(familyId)!.missingDueDates.includes(i.dueDate))
          .map((i) => ({ periodId: plan.period.id, planId: plan.id, familyId, concept: i.concept, expectedAmount: i.amount, dueDate: new Date(i.dueDate) })),
      );
      if (rows.length > 0) await tx.contribution.createMany({ data: rows });
      await tx.auditLog.create({
        data: {
          groupId,
          actorId,
          action: 'plan.addFamilies',
          entity: 'ContributionPlan',
          entityId: plan.id,
          after: { concept: plan.concept, families: input.familyIds.map((id) => byId.get(id)!.displayName), dueDates: chosen.map((i) => i.dueDate), generated: rows.length },
        },
      });
      return { generated: rows.length };
    });
  }

  /** Cobros del período con cuántas cuotas generaron y cuántas tienen dinero asociado. */
  async listPlans(periodId: string) {
    const plans = await this.prisma.contributionPlan.findMany({
      where: { periodId },
      orderBy: { createdAt: 'desc' },
      include: {
        contributions: {
          select: {
            familyId: true,
            voided: true,
            dueDate: true,
            payments: { where: { status: 'CONFIRMED' }, select: { id: true } },
            paymentReports: { where: { status: 'PENDING' }, select: { id: true } },
          },
        },
      },
    });
    return plans.map(({ contributions, ...p }) => {
      const active = contributions.filter((c) => !c.voided);
      return {
        ...p,
        total: contributions.length,
        active: active.length,
        voided: contributions.length - active.length,
        families: new Set(active.map((c) => c.familyId)).size,
        dueDates: new Set(active.map((c) => c.dueDate.toISOString().slice(0, 10))).size,
        withMoney: active.filter((c) => c.payments.length > 0 || c.paymentReports.length > 0).length,
      };
    });
  }

  /** Cuota con lo necesario para decidir si se puede corregir. */
  private async correctableContribution(tx: Prisma.TransactionClient, groupId: string, contributionId: string) {
    const c = await tx.contribution.findFirst({
      where: { id: contributionId, period: { groupId } },
      include: {
        period: { select: { status: true, year: true } },
        _count: { select: { payments: { where: { status: 'CONFIRMED' } }, paymentReports: { where: { status: 'PENDING' } } } },
      },
    });
    if (!c) throw new NotFoundException('Cuota no encontrada.');
    assertPeriodOpen(c.period.status === 'CLOSED');
    const usage = { voided: c.voided, confirmedPayments: c._count.payments, pendingReports: c._count.paymentReports };
    return { c, usage };
  }

  /** Anular una cuota sin pagos. Queda visible como anulada, con su motivo. */
  async voidContribution(groupId: string, actorId: string, contributionId: string, reason: string) {
    return this.prisma.serializable(async (tx) => {
      const { c, usage } = await this.correctableContribution(tx, groupId, contributionId);
      assertContributionCorrectable(usage);
      const updated = await tx.contribution.update({ where: { id: c.id }, data: { voided: true, voidReason: reason.trim() } });
      await tx.auditLog.create({
        data: { groupId, actorId, action: 'contribution.void', entity: 'Contribution', entityId: c.id, before: { voided: false }, after: { voided: true, voidReason: updated.voidReason } },
      });
      return updated;
    });
  }

  /** Corregir monto o vencimiento de una cuota sin pagos. */
  async updateContribution(groupId: string, actorId: string, contributionId: string, input: UpdateContributionInput) {
    return this.prisma.serializable(async (tx) => {
      const { c, usage } = await this.correctableContribution(tx, groupId, contributionId);
      assertContributionCorrectable(usage);
      if (input.dueDate) assertDateInPeriod(input.dueDate, c.period.year);
      const updated = await tx.contribution.update({
        where: { id: c.id },
        data: {
          ...(input.expectedAmount !== undefined ? { expectedAmount: input.expectedAmount } : {}),
          ...(input.dueDate ? { dueDate: new Date(input.dueDate) } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          groupId,
          actorId,
          action: 'contribution.update',
          entity: 'Contribution',
          entityId: c.id,
          before: { expectedAmount: c.expectedAmount, dueDate: c.dueDate.toISOString().slice(0, 10) },
          after: { expectedAmount: updated.expectedAmount, dueDate: updated.dueDate.toISOString().slice(0, 10), reason: input.reason },
        },
      });
      return updated;
    });
  }

  /** Eximir una cuota sin pagos, o quitarle la exención. */
  async setContributionExempt(groupId: string, actorId: string, contributionId: string, input: ExemptContributionInput) {
    return this.prisma.serializable(async (tx) => {
      const { c, usage } = await this.correctableContribution(tx, groupId, contributionId);
      if (input.exempt) assertContributionCorrectable(usage);
      else if (usage.voided) throw new DomainError('ALREADY_VOIDED', 'La cuota ya está anulada.');
      const updated = await tx.contribution.update({
        where: { id: c.id },
        data: { exempt: input.exempt, exemptReason: input.exempt ? input.reason!.trim() : null },
      });
      await tx.auditLog.create({
        data: {
          groupId,
          actorId,
          action: input.exempt ? 'contribution.exempt' : 'contribution.unexempt',
          entity: 'Contribution',
          entityId: c.id,
          before: { exempt: c.exempt, exemptReason: c.exemptReason },
          after: { exempt: updated.exempt, exemptReason: updated.exemptReason },
        },
      });
      return updated;
    });
  }

  /**
   * Anular un cobro completo, p. ej. uno cargado con montos o vencimientos equivocados.
   * Si alguna cuota tiene dinero asociado no se anula nada: se indica qué familias revisar.
   */
  async voidPlan(groupId: string, actorId: string, planId: string, reason: string) {
    return this.prisma.serializable(async (tx) => {
      const plan = await tx.contributionPlan.findFirst({
        where: { id: planId, period: { groupId } },
        include: {
          period: { select: { status: true } },
          contributions: {
            where: { voided: false },
            select: {
              id: true,
              family: { select: { displayName: true } },
              _count: { select: { payments: { where: { status: 'CONFIRMED' } }, paymentReports: { where: { status: 'PENDING' } } } },
            },
          },
        },
      });
      if (!plan) throw new NotFoundException('Cobro no encontrado.');
      assertPeriodOpen(plan.period.status === 'CLOSED');
      if (plan.contributions.length === 0) throw new DomainError('ALREADY_VOIDED', 'El cobro ya está anulado.');
      const blocked = plan.contributions.filter((c) => c._count.payments > 0 || c._count.paymentReports > 0);
      if (blocked.length > 0) {
        const names = [...new Set(blocked.map((c) => c.family.displayName))];
        throw new DomainError(
          'CONTRIBUTION_HAS_PAYMENTS',
          `No se anuló nada: ${blocked.length} cuota${blocked.length === 1 ? ' tiene' : 's tienen'} pagos registrados o en revisión (${names.slice(0, 5).join(', ')}${names.length > 5 ? '…' : ''}). Anula primero esos pagos o corrige las demás cuotas una por una.`,
        );
      }
      const ids = plan.contributions.map((c) => c.id);
      await tx.contribution.updateMany({ where: { id: { in: ids } }, data: { voided: true, voidReason: reason.trim() } });
      await tx.auditLog.create({
        data: { groupId, actorId, action: 'plan.void', entity: 'ContributionPlan', entityId: plan.id, after: { reason: reason.trim(), voided: ids.length } },
      });
      return { voided: ids.length };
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
    const result = await this.prisma.serializable(async (tx) => {
      const period = await tx.period.findFirst({ where: { id: periodId, groupId } });
      if (!period) throw new NotFoundException('Período no encontrado.');
      assertPeriodOpen(period.status === 'CLOSED');
      assertCloseConfirmation(input.confirmation, period.year);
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
    });
    // Recién ahora se borran los comprobantes de cuentas eliminadas y familias retiradas.
    await this.files.run();
    return result;
  }

  getClosure(periodId: string) {
    return this.prisma.periodClosure.findUnique({ where: { periodId }, include: { allocations: true } });
  }
}
