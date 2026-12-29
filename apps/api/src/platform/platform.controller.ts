import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { planRequestSchema, reviewPlanRequestSchema } from '@colectia/domain';
import { z } from 'zod';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { Limit } from '../common/rate-limit.guard.js';
import { parseBody } from '../common/zod.js';
import { PlatformService } from './platform.service.js';

const grantSchema = z.object({
  email: z.email().toLowerCase(),
  maxGroups: z.number().int().min(1).max(100).nullable().default(null),
  note: z.string().trim().max(200).optional(),
});

@Controller()
@UseGuards(SessionGuard)
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  /** Lo usa la web para mostrar u ocultar "Crear curso" y el acceso a la administración. */
  @Get('me/course-creation')
  async courseCreation(@CurrentUser() user: AuthUser) {
    return { ...(await this.platform.creationAccess(user)), isPlatformAdmin: this.platform.isPlatformAdmin(user.email) };
  }

  /** Solicitudes propias, para mostrar en qué van. */
  @Get('me/plan-requests')
  myRequests(@CurrentUser() user: AuthUser) {
    return this.platform.ownRequests(user.id);
  }

  @Post('me/plan-requests')
  @Limit({ bucket: 'plan-requests', max: 20, windowMs: 60 * 60 * 1000 })
  createRequest(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.platform.createRequest(user, parseBody(planRequestSchema, body));
  }

  @Get('platform/plan-requests')
  requests(@CurrentUser() user: AuthUser) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.listRequests();
  }

  @Post('platform/plan-requests/:id/review')
  @HttpCode(200)
  review(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.reviewRequest(user, id, parseBody(reviewPlanRequestSchema, body).decision);
  }

  @Post('platform/groups/:id/founder')
  @HttpCode(204)
  async founder(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    this.platform.assertPlatformAdmin(user.email);
    await this.platform.setFounder(user, id, parseBody(z.object({ founder: z.boolean() }), body).founder);
  }

  @Get('platform/creators')
  creators(@CurrentUser() user: AuthUser) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.listGrants();
  }

  @Get('platform/groups')
  groups(@CurrentUser() user: AuthUser) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.listGroups();
  }

  @Post('platform/creators')
  grant(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.grant(user, parseBody(grantSchema, body));
  }

  @Delete('platform/creators/:id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.platform.assertPlatformAdmin(user.email);
    await this.platform.revoke(user, id);
  }
}
