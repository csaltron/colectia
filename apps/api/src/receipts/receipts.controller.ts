import { Controller, Get, Param, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Permission } from '@colectia/domain';
import type { Response } from 'express';
import { AccessService } from '../access/access.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { MAX_RECEIPT_BYTES } from './file-type.js';
import { ReceiptsService } from './receipts.service.js';

@Controller('groups/:groupId')
@UseGuards(SessionGuard)
export class ReceiptsController {
  constructor(
    private readonly receipts: ReceiptsService,
    private readonly access: AccessService,
  ) {}

  @Post('movements/:movementId/receipts')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 } }))
  async upload(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('movementId') movementId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_WRITE);
    return this.receipts.upload(groupId, user.id, movementId, file);
  }

  @Get('receipts/:receiptId')
  async read(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('receiptId') receiptId: string,
    @Res() res: Response,
  ) {
    await this.access.require(user.id, groupId, Permission.RECEIPTS_READ);
    const { data, mimeType, fileName } = await this.receipts.read(groupId, user.id, receiptId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(data);
  }
}
