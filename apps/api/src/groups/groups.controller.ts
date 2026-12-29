import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_IMPORT_BYTES } from './family-import.js';
import type { Response } from 'express';
import {
  acceptInvitationSchema,
  createFamilySchema,
  createGroupSchema,
  createPeriodSchema,
  changeRoleSchema,
  renameFamilySchema,
  inviteMemberSchema,
  Permission,
} from '@colectia/domain';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { setSessionCookie } from '../auth/auth.controller.js';
import { AuthService } from '../auth/auth.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { Limit } from '../common/rate-limit.guard.js';
import { parseBody } from '../common/zod.js';
import { GroupsService } from './groups.service.js';

@Controller()
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly access: AccessService,
    private readonly auth: AuthService,
  ) {}

  @Post('groups')
  @UseGuards(SessionGuard)
  @Limit({ bucket: 'groups.create', max: 20, windowMs: 60 * 60 * 1000 })
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.groups.createGroup(user, parseBody(createGroupSchema, body));
  }

  @Post('groups/:groupId/periods')
  @UseGuards(SessionGuard)
  async createPeriod(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.PERIOD_MANAGE);
    const { year, openingBalance } = parseBody(createPeriodSchema, body);
    return this.groups.createPeriod(groupId, user.id, year, openingBalance);
  }

  @Get('groups/:groupId/admin')
  @UseGuards(SessionGuard)
  async overview(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    return this.groups.overview(groupId);
  }

  @Post('groups/:groupId/families')
  @UseGuards(SessionGuard)
  async createFamily(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    return this.groups.createFamily(groupId, user.id, parseBody(createFamilySchema, body).displayName);
  }

  /** Importación desde Excel o CSV. dryRun=1 devuelve la vista previa sin crear nada. */
  @Post('groups/:groupId/families/import')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }))
  async importFamilies(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Query('dryRun') dryRun: string | undefined,
    @Body() body: { invite?: string },
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    if (!file) throw new BadRequestException('Adjunta una planilla .xlsx o .csv.');
    return this.groups.importFamilies(groupId, user.id, file.buffer, { dryRun: dryRun === '1' || dryRun === 'true', invite: body?.invite === 'true' });
  }

  @Post('groups/:groupId/families/:familyId')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async renameFamily(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('familyId') familyId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    return this.groups.renameFamily(groupId, user.id, familyId, parseBody(renameFamilySchema, body).displayName);
  }

  @Post('groups/:groupId/invitations/:invitationId/revoke')
  @UseGuards(SessionGuard)
  @HttpCode(204)
  async revokeInvitation(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('invitationId') invitationId: string) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    await this.groups.revokeInvitation(groupId, user.id, invitationId);
  }

  @Post('groups/:groupId/memberships/:membershipId/remove')
  @UseGuards(SessionGuard)
  @HttpCode(204)
  async removeMembership(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('membershipId') membershipId: string) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    await this.groups.removeMembership(groupId, user.id, membershipId);
  }

  @Post('groups/:groupId/memberships/:membershipId/role')
  @UseGuards(SessionGuard)
  @HttpCode(200)
  async changeRole(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('membershipId') membershipId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    return this.groups.changeRole(groupId, user.id, membershipId, parseBody(changeRoleSchema, body).role);
  }

  @Post('groups/:groupId/families/:familyId/active')
  @UseGuards(SessionGuard)
  @HttpCode(204)
  async setFamilyActive(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('familyId') familyId: string,
    @Body() body: unknown,
  ) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    const { active } = parseBody(z.object({ active: z.boolean() }), body);
    await this.groups.setFamilyActive(groupId, user.id, familyId, active);
  }

  @Post('groups/:groupId/invitations')
  @UseGuards(SessionGuard)
  async invite(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MEMBERS_MANAGE);
    const { email, role, familyId } = parseBody(inviteMemberSchema, body);
    return this.groups.invite(groupId, user.id, email, role, familyId || undefined);
  }

  @Get('invitations/preview')
  @Limit({ bucket: 'invitations.preview', max: 60, windowMs: 15 * 60 * 1000 })
  preview(@Query('token') token: string) {
    return this.groups.previewInvitation(token ?? '');
  }

  /** Acepta la invitación y deja la sesión iniciada. */
  @Post('invitations/accept')
  @Limit({ bucket: 'invitations.accept', max: 30, windowMs: 15 * 60 * 1000 })
  async accept(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { token, name, accepted } = parseBody(acceptInvitationSchema, body);
    const { userId, groupId } = await this.groups.acceptInvitation(token, name, accepted);
    setSessionCookie(res, await this.auth.createSession(userId));
    return { groupId };
  }
}
