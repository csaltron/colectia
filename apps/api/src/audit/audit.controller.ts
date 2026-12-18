import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AUDIT_CATEGORIES, Permission, type AuditCategory } from '@colectia/domain';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { parseBody } from '../common/zod.js';
import { AuditService } from './audit.service.js';

const querySchema = z.object({
  category: z.enum(Object.keys(AUDIT_CATEGORIES) as [AuditCategory, ...AuditCategory[]]).optional(),
  actorId: z.string().min(1).max(40).optional(),
  cursor: z.string().min(1).max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Bitácora del curso: solo lectura, para admin, tesorero y directiva. */
@Controller('groups/:groupId/audit')
@UseGuards(SessionGuard)
export class AuditController {
  constructor(
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Query() query: unknown) {
    await this.access.require(user.id, groupId, Permission.AUDIT_READ);
    return this.audit.list(groupId, parseBody(querySchema, query));
  }
}
