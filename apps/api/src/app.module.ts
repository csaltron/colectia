import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimitGuard } from './common/rate-limit.guard.js';
import { MailModule } from './mail/mail.module.js';
import { AccessModule } from './access/access.module.js';
import { AuthModule } from './auth/auth.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { GroupsModule } from './groups/groups.module.js';
import { ReceiptsModule } from './receipts/receipts.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { RemindersModule } from './reminders/reminders.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuditModule } from './audit/audit.module.js';

@Controller()
class HealthController {
  @Get('health')
  health() {
    return { ok: true };
  }
}

// Sin telemetría de terceros: la app trata datos de familias (Ley 19.628 / 21.719).
@Module({
  imports: [PrismaModule, MailModule, AuthModule, AccessModule, FinanceModule, GroupsModule, ReceiptsModule, ReportsModule, RemindersModule, AuditModule],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: RateLimitGuard }],
})
export class AppModule {}
