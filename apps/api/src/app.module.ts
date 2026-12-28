import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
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
import { PrismaService } from './prisma/prisma.service.js';
import { AuditModule } from './audit/audit.module.js';
import { StorageModule } from './storage/storage.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { PlatformModule } from './platform/platform.module.js';

@Controller()
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Lo usa el chequeo de disponibilidad (deploy/README.md §12): revisa también la base. */
  @Get('health')
  async health() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({ ok: false, db: false });
    }
    return { ok: true };
  }
}

// Sin telemetría de terceros: la app trata datos de familias (Ley 19.628 / 21.719).
@Module({
  imports: [PrismaModule, MailModule, StorageModule, AuthModule, AccessModule, FinanceModule, GroupsModule, ReceiptsModule, ReportsModule, RemindersModule, AuditModule, PlatformModule, PrivacyModule],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: RateLimitGuard }],
})
export class AppModule {}
