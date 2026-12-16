import { Body, Controller, Get, HttpCode, Param, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { can, Permission, reportPaymentSchema, reviewPaymentReportSchema } from '@colectia/domain';
import { AccessService } from '../access/access.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { parseBody } from '../common/zod.js';
import { MAX_RECEIPT_BYTES } from './file-type.js';
import { PaymentReportsService } from './payment-reports.service.js';

@Controller('groups/:groupId')
@UseGuards(SessionGuard)
export class PaymentReportsController {
  constructor(
    private readonly reports: PaymentReportsService,
    private readonly access: AccessService,
  ) {}

  /** El apoderado informa un pago de su familia con el comprobante (multipart: file + campos). */
  @Post('payment-reports')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 } }))
  async create(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Body() body: unknown,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const access = await this.access.require(user.id, groupId, Permission.PAYMENTS_REPORT);
    return this.reports.create(groupId, user.id, access.familyIds, parseBody(reportPaymentSchema, body), file);
  }

  /** Tesorería ve todos; el apoderado, solo los de su familia. */
  @Get('periods/:periodId/payment-reports')
  async list(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    const access = await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_READ_OWN);
    const reviewer = can(access.roles, Permission.MOVEMENTS_WRITE);
    return this.reports.list(groupId, periodId, reviewer ? undefined : access.familyIds);
  }

  @Get('payment-reports/:reportId/file')
  async file(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('reportId') reportId: string, @Res() res: Response) {
    const access = await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_READ_OWN);
    const reviewer = can(access.roles, Permission.MOVEMENTS_WRITE);
    const { data, mimeType, fileName } = await this.reports.file(groupId, user.id, reportId, reviewer ? undefined : access.familyIds);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(data);
  }

  @Post('payment-reports/:reportId/review')
  @HttpCode(200)
  async review(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('reportId') reportId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_WRITE);
    return this.reports.review(groupId, user.id, reportId, parseBody(reviewPaymentReportSchema, body));
  }
}
