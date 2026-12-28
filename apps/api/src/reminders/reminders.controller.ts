import { Body, Controller, ForbiddenException, Get, Headers, HttpCode, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { Permission, reminderSettingsSchema } from '@colectia/domain';
import { timingSafeEqual } from 'node:crypto';
import { AccessService } from '../access/access.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { Limit } from '../common/rate-limit.guard.js';
import { parseBody } from '../common/zod.js';
import { PrivacyService } from '../privacy/privacy.service.js';
import { RemindersService } from './reminders.service.js';

@Controller()
export class RemindersController {
  constructor(
    private readonly reminders: RemindersService,
    private readonly access: AccessService,
    private readonly privacy: PrivacyService,
  ) {}

  @Get('groups/:groupId/reminders')
  @UseGuards(SessionGuard)
  async settings(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.reminders.settings(groupId);
  }

  @Post('groups/:groupId/reminders/settings')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async setSettings(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.reminders.setEnabled(groupId, user.id, parseBody(reminderSettingsSchema, body).enabled);
  }

  /** Envío manual desde el resumen del período. */
  @Post('groups/:groupId/periods/:periodId/reminders')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async sendNow(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.reminders.runForPeriod(groupId, periodId, 'manual', user.id);
  }

  /**
   * Tarea diaria (Cloud Scheduler). Exige el encabezado X-Cron-Secret igual a CRON_SECRET;
   * sin CRON_SECRET configurado el endpoint no existe.
   */
  @Post('internal/reminders/run')
  @HttpCode(200)
  @Limit({ bucket: 'internal.reminders', max: 10, windowMs: 60 * 60 * 1000 })
  async run(@Headers('x-cron-secret') secret: string | undefined) {
    const expected = process.env.CRON_SECRET;
    if (!expected) throw new NotFoundException();
    const a = Buffer.from(secret ?? '');
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ForbiddenException();
    // Reintenta archivos de comprobantes que no se pudieron borrar al eliminar datos personales.
    await this.privacy.flushFileDeletions();
    return this.reminders.runAll();
  }
}
