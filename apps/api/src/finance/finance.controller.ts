import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  addPlanFamiliesSchema,
  can,
  closePeriodSchema,
  createActivitySchema,
  ActivityStatus,
  createContributionPlanSchema,
  createMovementSchema,
  exemptContributionSchema,
  listMovementsSchema,
  updateContributionSchema,
  voidContributionSchema,
  updateActivitySchema,
  Permission,
  voidMovementSchema,
} from '@colectia/domain';
import { AccessService } from '../access/access.service.js';
import { CurrentUser, SessionGuard, type AuthUser } from '../auth/session.guard.js';
import { parseBody } from '../common/zod.js';
import { FinanceService } from './finance.service.js';

@Controller('groups/:groupId')
@UseGuards(SessionGuard)
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly access: AccessService,
  ) {}

  @Get('periods/:periodId/summary')
  async summary(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_READ);
    return this.finance.summary(groupId, periodId);
  }

  @Get('periods/:periodId/movements')
  async movements(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('periodId') periodId: string,
    @Query() query: unknown,
  ) {
    const access = await this.access.require(user.id, groupId, Permission.MOVEMENTS_READ);
    await this.finance.getPeriod(groupId, periodId);
    const visibleFamilies = can(access.roles, Permission.CONTRIBUTIONS_READ_ALL) ? 'all' : access.familyIds;
    return this.finance.listMovements(periodId, visibleFamilies, parseBody(listMovementsSchema, query));
  }

  @Post('movements')
  async createMovement(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_WRITE);
    return this.finance.createMovement(groupId, user.id, parseBody(createMovementSchema, body));
  }

  @Post('movements/:movementId/void')
  async voidMovement(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('movementId') movementId: string,
    @Body() body: unknown,
  ) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_WRITE);
    const { reason } = parseBody(voidMovementSchema, body);
    return this.finance.voidMovement(groupId, user.id, movementId, reason);
  }

  @Post('contribution-plans')
  async createPlan(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.finance.createPlan(groupId, user.id, parseBody(createContributionPlanSchema, body));
  }

  @Get('periods/:periodId/contribution-plans')
  async plans(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    await this.finance.getPeriod(groupId, periodId);
    return this.finance.listPlans(periodId);
  }

  @Get('periods/:periodId/plans-missing-families')
  async plansMissingFamilies(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    await this.finance.getPeriod(groupId, periodId);
    return this.finance.plansMissingFamilies(groupId, periodId);
  }

  @Get('contribution-plans/:planId/missing-families')
  async planMissingFamilies(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('planId') planId: string) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.finance.planMissingFamilies(groupId, planId);
  }

  @Post('contribution-plans/:planId/families')
  async addPlanFamilies(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('planId') planId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.finance.addPlanFamilies(groupId, user.id, planId, parseBody(addPlanFamiliesSchema, body));
  }

  @Post('contribution-plans/:planId/void')
  @HttpCode(200)
  async voidPlan(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('planId') planId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    const { reason } = parseBody(voidContributionSchema, body);
    return this.finance.voidPlan(groupId, user.id, planId, reason);
  }

  @Post('contributions/:contributionId')
  @HttpCode(200)
  async updateContribution(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('contributionId') contributionId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.finance.updateContribution(groupId, user.id, contributionId, parseBody(updateContributionSchema, body));
  }

  @Post('contributions/:contributionId/void')
  @HttpCode(200)
  async voidContribution(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('contributionId') contributionId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    const { reason } = parseBody(voidContributionSchema, body);
    return this.finance.voidContribution(groupId, user.id, contributionId, reason);
  }

  @Post('contributions/:contributionId/exempt')
  @HttpCode(200)
  async exemptContribution(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('contributionId') contributionId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_MANAGE);
    return this.finance.setContributionExempt(groupId, user.id, contributionId, parseBody(exemptContributionSchema, body));
  }

  /** Categorías activas para los formularios de movimiento. */
  @Get('categories')
  async categories(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_READ);
    return this.finance.listCategories(groupId);
  }

  /** Familias del curso (solo quienes ven todos los aportes). */
  @Get('families')
  async families(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string) {
    await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_READ_ALL);
    return this.finance.listFamilies(groupId);
  }

  @Get('periods/:periodId/contributions')
  async contributions(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    const access = await this.access.require(user.id, groupId, Permission.CONTRIBUTIONS_READ_OWN);
    await this.finance.getPeriod(groupId, periodId);
    const seeAll = can(access.roles, Permission.CONTRIBUTIONS_READ_ALL);
    return this.finance.listContributions(periodId, seeAll ? undefined : access.familyIds);
  }

  @Get('periods/:periodId/activities')
  async activities(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    await this.access.require(user.id, groupId, Permission.MOVEMENTS_READ);
    await this.finance.getPeriod(groupId, periodId);
    return this.finance.listActivities(periodId);
  }

  @Post('activities')
  async createActivity(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.ACTIVITIES_MANAGE);
    return this.finance.createActivity(groupId, user.id, parseBody(createActivitySchema, body));
  }

  @Post('activities/:activityId')
  @HttpCode(200)
  async updateActivity(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('activityId') activityId: string,
    @Body() body: unknown,
  ) {
    await this.access.require(user.id, groupId, Permission.ACTIVITIES_MANAGE);
    return this.finance.updateActivity(groupId, user.id, activityId, parseBody(updateActivitySchema, body));
  }

  @Post('activities/:activityId/status')
  @HttpCode(204)
  async activityStatus(
    @CurrentUser() user: AuthUser,
    @Param('groupId') groupId: string,
    @Param('activityId') activityId: string,
    @Body() body: unknown,
  ) {
    await this.access.require(user.id, groupId, Permission.ACTIVITIES_MANAGE);
    const { status } = parseBody(z.object({ status: z.enum(ActivityStatus) }), body);
    await this.finance.setActivityStatus(groupId, user.id, activityId, status);
  }

  @Post('periods/:periodId/close')
  async close(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string, @Body() body: unknown) {
    await this.access.require(user.id, groupId, Permission.PERIOD_MANAGE);
    return this.finance.closePeriod(groupId, user.id, periodId, parseBody(closePeriodSchema, body));
  }

  @Get('periods/:periodId/closure')
  async closure(@CurrentUser() user: AuthUser, @Param('groupId') groupId: string, @Param('periodId') periodId: string) {
    await this.access.require(user.id, groupId, Permission.REPORTS_READ);
    await this.finance.getPeriod(groupId, periodId);
    return (await this.finance.getClosure(periodId)) ?? {};
  }
}
