import { Body, Controller, Get, HttpCode, Param, Post, Res, UseGuards } from '@nestjs/common';
import { assertDeletionConfirmation, deletionConfirmationSchema, Permission } from '@colectia/domain';
import type { Response } from 'express';
import { AccessService } from '../access/access.service.js';
import { clearSessionCookie } from '../auth/auth.controller.js';
import { AllowWithoutAcceptance } from '../auth/legal.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { parseBody } from '../common/zod.js';
import { PrivacyService } from './privacy.service.js';

@Controller()
@UseGuards(SessionGuard)
export class PrivacyController {
  constructor(
    private readonly privacy: PrivacyService,
    private readonly access: AccessService,
  ) {}

  /** Qué impide hoy eliminar la cuenta, para explicarlo antes de pedir la confirmación. */
  @Get('auth/me/deletion')
  @AllowWithoutAcceptance()
  async deletionStatus(@CurrentUser() user: AuthUser) {
    return { blockers: await this.privacy.accountBlockers(user) };
  }

  /** La persona elimina su propia cuenta. Confirma escribiendo su correo. */
  @Post('auth/me/deletion')
  @AllowWithoutAcceptance()
  @HttpCode(204)
  async deleteAccount(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    assertDeletionConfirmation(parseBody(deletionConfirmationSchema, body).confirmation, user.email);
    await this.privacy.deleteAccount(user.id);
    clearSessionCookie(res);
  }

  /** El administrador del curso elimina los datos de una familia que se fue. */
  @Post('groups/:groupId/families/:familyId/anonymize')
  @HttpCode(200)
  async anonymizeFamily(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('familyId') familyId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    const { confirmation } = parseBody(deletionConfirmationSchema, body);
    return this.privacy.anonymizeFamily(groupId, user.id, familyId, confirmation);
  }
}
