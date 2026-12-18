import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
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
