import { Injectable, Logger } from '@nestjs/common';
import { DELETED_FILE_LABEL } from '@colectia/domain';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReceiptStorage } from './storage.js';

/**
 * Borra los comprobantes de pago de cuentas eliminadas y familias retiradas. Mientras el período
 * está abierto se conservan, porque respaldan la rendición; se borran al cerrarlo (decisión de
 * Carlos, 2026-12-28). Las boletas de gastos no se tocan.
 */
@Injectable()
export class FileCleanupService {
  private readonly logger = new Logger('FileCleanup');

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ReceiptStorage,
  ) {}

  /** Corta el acceso a los comprobantes que ya corresponde borrar y anota sus archivos. */
  async markDue(tx: Prisma.TransactionClient): Promise<void> {
    const now = new Date();
    const reports = await tx.$queryRaw<{ storageKey: string }[]>`
      UPDATE "PaymentReport" r SET "purgedAt" = ${now}, "fileName" = ${DELETED_FILE_LABEL}
      FROM "Period" p, "Family" f
      WHERE p."id" = r."periodId" AND f."id" = r."familyId" AND r."purgedAt" IS NULL AND p."status" = 'CLOSED'
        AND (f."anonymizedAt" IS NOT NULL OR EXISTS (SELECT 1 FROM "User" u WHERE u."id" = r."createdById" AND u."deletedAt" IS NOT NULL))
      RETURNING r."storageKey"`;
    const receipts = await tx.$queryRaw<{ storageKey: string }[]>`
      UPDATE "Receipt" r SET "purgedAt" = ${now}, "fileName" = ${DELETED_FILE_LABEL}
      FROM "Movement" m, "Period" p, "Contribution" c, "Family" f
      WHERE m."id" = r."movementId" AND p."id" = m."periodId" AND c."id" = m."contributionId" AND f."id" = c."familyId"
        AND r."purgedAt" IS NULL AND p."status" = 'CLOSED' AND f."anonymizedAt" IS NOT NULL
      RETURNING r."storageKey"`;
    await tx.fileDeletion.createMany({ data: [...reports, ...receipts].map(({ storageKey }) => ({ storageKey })), skipDuplicates: true });
  }

  /**
   * Marca lo pendiente y borra los archivos anotados. No falla: si algo sale mal, queda para la
   * próxima eliminación, el próximo cierre o la tarea diaria.
   */
  async run(): Promise<void> {
    try {
      await this.prisma.$transaction((tx) => this.markDue(tx));
      for (const { storageKey } of await this.prisma.fileDeletion.findMany({ orderBy: { createdAt: 'asc' }, take: 500 })) {
        try {
          await this.storage.delete(storageKey);
          await this.prisma.fileDeletion.deleteMany({ where: { storageKey } });
        } catch (e) {
          this.logger.error(`No se pudo borrar un comprobante, se reintentará: ${(e as Error).message}`);
        }
      }
    } catch (e) {
      this.logger.error(`Limpieza de comprobantes incompleta, se reintentará: ${(e as Error).message}`);
    }
  }
}
