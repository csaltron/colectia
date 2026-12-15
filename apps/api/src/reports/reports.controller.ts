import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { Permission } from '@colectia/domain';
import type { Response } from 'express';
import { AccessService } from '../access/access.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { ReportsService } from './reports.service.js';

@Controller('groups/:groupId/periods/:periodId')
@UseGuards(SessionGuard)
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly access: AccessService,
  ) {}

  /** Rendición descargable. Apoderados incluidos (PRD 5.7: acceder a rendiciones). */
  @Get('report.:format')
  async report(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('periodId') periodId: string,
    @Param('format') format: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
  ) {
    await this.access.require(user.id, groupId, Permission.REPORTS_READ);
    const ctx = await this.reports.build(groupId, periodId, from, to);
    const base = `rendicion-${ctx.groupName}-${ctx.report.from}-a-${ctx.report.to}`.replace(/[^\p{L}\p{N}-]+/gu, '-');
    if (format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(base)}.xlsx`);
      res.send(await this.reports.xlsx(ctx));
      return;
    }
    if (format !== 'pdf') {
      res.status(404).json({ message: 'Formato no disponible. Usa pdf o xlsx.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(base)}.pdf`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(await this.reports.pdf(ctx));
  }
}
