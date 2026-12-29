import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { courseRequestSchema, reviewCourseRequestSchema } from '@colectia/domain';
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

  /** Última solicitud de la persona, para mostrarle en qué va. */
  @Get('me/course-request')
  async myRequest(@CurrentUser() user: AuthUser) {
    return { request: await this.platform.latestRequest(user.id) };
  }

  @Post('me/course-request')
  @Limit({ bucket: 'course-request', max: 10, windowMs: 60 * 60 * 1000 })
  async requestCourse(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return { request: await this.platform.requestCourse(user, parseBody(courseRequestSchema, body)) };
  }

  @Get('platform/course-requests')
  requests(@CurrentUser() user: AuthUser) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.listRequests();
  }

  @Post('platform/course-requests/:id/review')
  @HttpCode(200)
  review(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    this.platform.assertPlatformAdmin(user.email);
    return this.platform.reviewRequest(user, id, parseBody(reviewCourseRequestSchema, body).decision);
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
