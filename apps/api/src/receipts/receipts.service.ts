import { BadRequestException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { assertPeriodOpen } from '@colectia/domain';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReceiptStorage } from '../storage/storage.js';
import { ALLOWED, MAX_RECEIPT_BYTES, sniffMime } from './file-type.js';

@Injectable()
export class ReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ReceiptStorage,
  ) {}

  /** Regla 6: todo comprobante pertenece a un movimiento del curso. */
  async upload(groupId: string, actorId: string, movementId: string, file: { buffer: Buffer; originalname: string; size: number } | undefined) {
    if (!file) throw new BadRequestException('Adjunta un archivo.');
    if (file.size > MAX_RECEIPT_BYTES) throw new BadRequestException('El archivo supera 10 MB.');
    const mime = sniffMime(file.buffer);
    if (!mime) throw new BadRequestException('Formato no permitido. Usa PDF, JPG, PNG o WEBP.');

    const movement = await this.prisma.movement.findFirst({
      where: { id: movementId, period: { groupId } },
      include: { period: { select: { status: true } } },
    });
    if (!movement) throw new NotFoundException('Movimiento no encontrado.');
    assertPeriodOpen(movement.period.status === 'CLOSED');

    const key = `${groupId}/${movement.id}/${randomUUID()}.${ALLOWED[mime]}`;
    await this.storage.put(key, file.buffer, mime);
    const fileName = file.originalname.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120) || `comprobante.${ALLOWED[mime]}`;
    const receipt = await this.prisma.receipt.create({
      data: { movementId: movement.id, storageKey: key, fileName, mimeType: mime, sizeBytes: file.size, uploadedById: actorId },
    });
    await this.prisma.auditLog.create({
      data: { groupId, actorId, action: 'receipt.upload', entity: 'Receipt', entityId: receipt.id, after: { movementId, fileName, mime, size: file.size } },
    });
    return { id: receipt.id, fileName: receipt.fileName };
  }

  /** Devuelve el archivo y registra quién lo vio (pendiente legal: registro de accesos). */
  async read(groupId: string, actorId: string, receiptId: string) {
    const receipt = await this.prisma.receipt.findFirst({ where: { id: receiptId, movement: { period: { groupId } } } });
    if (!receipt) throw new NotFoundException('Comprobante no encontrado.');
    if (receipt.purgedAt) throw new GoneException('El comprobante se eliminó junto con los datos personales de la familia.');
    const data = await this.storage.get(receipt.storageKey);
    await this.prisma.auditLog.create({ data: { groupId, actorId, action: 'receipt.view', entity: 'Receipt', entityId: receipt.id } });
    return { data, mimeType: receipt.mimeType, fileName: receipt.fileName };
  }
}
