import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  assertDateInPeriod,
  assertPaymentAllowed,
  assertPeriodOpen,
  formatClp,
  pendingAmount,
  type ReportPaymentInput,
  type ReviewPaymentReportInput,
} from '@colectia/domain';
import { randomUUID } from 'node:crypto';
import { FinanceService } from '../finance/finance.service.js';
import { Mailer } from '../mail/mailer.js';
import { paymentReviewedEmail } from '../mail/templates.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReceiptStorage } from '../storage/storage.js';
import { ALLOWED, MAX_RECEIPT_BYTES, sniffMime } from './file-type.js';

type UploadedFile = { buffer: Buffer; originalname: string; size: number };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const safeName = (name: string, ext: string) => name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120) || `comprobante.${ext}`;

/**
 * Pagos informados por apoderados (PRD 5.2, extensión): el apoderado sube su comprobante
 * y tesorería lo aprueba (se crea el movimiento) o lo rechaza con motivo.
 */
@Injectable()
export class PaymentReportsService {
  private readonly logger = new Logger('PaymentReports');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ReceiptStorage,
    private readonly finance: FinanceService,
    private readonly mailer: Mailer,
  ) {}

  async create(groupId: string, actorId: string, familyIds: string[], input: ReportPaymentInput, file: UploadedFile | undefined) {
    if (!file) throw new BadRequestException('Adjunta el comprobante de pago.');
    if (file.size > MAX_RECEIPT_BYTES) throw new BadRequestException('El archivo supera 10 MB.');
    const mime = sniffMime(file.buffer);
    if (!mime) throw new BadRequestException('Formato no permitido. Usa PDF, JPG, PNG o WEBP.');

    const contribution = await this.prisma.contribution.findFirst({
      where: { id: input.contributionId, period: { groupId } },
      include: { period: true, payments: { select: { amount: true, status: true } } },
    });
    if (!contribution) throw new NotFoundException('Aporte no encontrado.');
    // Solo se informan pagos de la propia familia.
    if (!familyIds.includes(contribution.familyId)) throw new ForbiddenException('Solo puedes informar pagos de tu familia.');
    assertPeriodOpen(contribution.period.status === 'CLOSED');
    assertDateInPeriod(input.paidOn, contribution.period.year);
    assertPaymentAllowed(contribution, contribution.payments, input.amount);
    const open = await this.prisma.paymentReport.count({ where: { contributionId: contribution.id, status: 'PENDING' } });
    if (open > 0) throw new ConflictException('Ya hay un pago informado para esta cuota esperando revisión.');

    const ext = ALLOWED[mime];
    const key = `${groupId}/informados/${randomUUID()}.${ext}`;
    await this.storage.put(key, file.buffer, mime);
    const report = await this.prisma.paymentReport.create({
      data: {
        periodId: contribution.periodId,
        contributionId: contribution.id,
        familyId: contribution.familyId,
        amount: input.amount,
        paidOn: new Date(input.paidOn),
        note: input.note || undefined,
        storageKey: key,
        fileName: safeName(file.originalname, ext),
        mimeType: mime,
        sizeBytes: file.size,
        createdById: actorId,
      },
    });
    await this.prisma.auditLog.create({
      data: { groupId, actorId, action: 'payment-report.create', entity: 'PaymentReport', entityId: report.id, after: { contributionId: contribution.id, amount: input.amount, paidOn: input.paidOn } },
    });
    return { id: report.id, status: report.status };
  }

  /** familyIds limita al apoderado a los pagos de su familia. */
  async list(groupId: string, periodId: string, familyIds?: string[]) {
    const rows = await this.prisma.paymentReport.findMany({
      where: { periodId, period: { groupId }, ...(familyIds ? { familyId: { in: familyIds } } : {}) },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        family: { select: { displayName: true } },
        contribution: { select: { concept: true, expectedAmount: true, exempt: true, voided: true, payments: { select: { amount: true, status: true } } } },
      },
    });
    return rows.map(({ contribution, storageKey: _key, ...r }) => ({
      ...r,
      paidOn: iso(r.paidOn),
      concept: contribution.concept,
      contributionPending: pendingAmount(contribution, contribution.payments),
    }));
  }

  async file(groupId: string, actorId: string, reportId: string, familyIds?: string[]) {
    const report = await this.prisma.paymentReport.findFirst({ where: { id: reportId, period: { groupId } } });
    if (!report) throw new NotFoundException('Pago informado no encontrado.');
    if (familyIds && !familyIds.includes(report.familyId)) throw new ForbiddenException('No tienes acceso a este comprobante.');
    if (report.purgedAt) throw new GoneException('El comprobante se eliminó junto con los datos personales de quien lo envió.');
    const data = await this.storage.get(report.storageKey);
    await this.prisma.auditLog.create({ data: { groupId, actorId, action: 'payment-report.view', entity: 'PaymentReport', entityId: report.id } });
    return { data, mimeType: report.mimeType, fileName: report.fileName };
  }

  async review(groupId: string, actorId: string, reportId: string, input: ReviewPaymentReportInput) {
    const outcome = await this.prisma.serializable(async (tx) => {
      const report = await tx.paymentReport.findFirst({
        where: { id: reportId, period: { groupId } },
        include: { contribution: { select: { concept: true } } },
      });
      if (!report) throw new NotFoundException('Pago informado no encontrado.');
      if (report.status !== 'PENDING') throw new ConflictException('Este pago informado ya fue revisado.');

      if (input.decision === 'REJECT') {
        await tx.paymentReport.update({
          where: { id: report.id },
          data: { status: 'REJECTED', rejectReason: input.reason, reviewedById: actorId, reviewedAt: new Date() },
        });
        await tx.auditLog.create({
          data: { groupId, actorId, action: 'payment-report.reject', entity: 'PaymentReport', entityId: report.id, after: { reason: input.reason } },
        });
        return { report, movementId: undefined as string | undefined };
      }

      // Aprobar = registrar el pago con las mismas reglas que un pago manual (período abierto, sin sobrepago).
      const movement = await this.finance.createMovementTx(tx, groupId, actorId, {
        periodId: report.periodId,
        type: 'INCOME',
        amount: report.amount,
        occurredOn: iso(report.paidOn),
        description: `Pago informado por apoderado${report.note ? `: ${report.note}` : ''}`.slice(0, 300),
        contributionId: report.contributionId,
      });
      // El comprobante queda en el pago informado, no como Receipt público del movimiento:
      // una transferencia muestra nombre y banco del apoderado, así que solo lo ven tesorería y su familia.
      await tx.paymentReport.update({
        where: { id: report.id },
        data: { status: 'APPROVED', movementId: movement.id, reviewedById: actorId, reviewedAt: new Date() },
      });
      await tx.auditLog.create({
        data: { groupId, actorId, action: 'payment-report.approve', entity: 'PaymentReport', entityId: report.id, after: { movementId: movement.id } },
      });
      return { report, movementId: movement.id };
    });

    await this.notify(groupId, outcome.report, input).catch((e: Error) => this.logger.error(`Aviso de revisión no enviado: ${e.message}`));
    return { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', movementId: outcome.movementId };
  }

  private async notify(
    groupId: string,
    report: { createdById: string; periodId: string; amount: number; contribution: { concept: string } },
    input: ReviewPaymentReportInput,
  ) {
    const [user, group] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: report.createdById }, select: { email: true } }),
      this.prisma.group.findUniqueOrThrow({ where: { id: groupId }, select: { name: true } }),
    ]);
    if (!user) return;
    const link = `${process.env.WEB_URL ?? 'http://localhost:3001'}/g/${groupId}/p/${report.periodId}`;
    await this.mailer.send(
      paymentReviewedEmail(user.email, {
        approved: input.decision === 'APPROVE',
        concept: report.contribution.concept,
        amount: formatClp(report.amount),
        groupName: group.name,
        reason: input.decision === 'REJECT' ? input.reason : undefined,
        link,
      }),
    );
  }
}
