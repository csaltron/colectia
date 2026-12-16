import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { ReceiptStorage, receiptStorageFromEnv } from '../storage/storage.js';
import { PaymentReportsController } from './payment-reports.controller.js';
import { PaymentReportsService } from './payment-reports.service.js';
import { ReceiptsController } from './receipts.controller.js';
import { ReceiptsService } from './receipts.service.js';

@Module({
  imports: [FinanceModule],
  controllers: [ReceiptsController, PaymentReportsController],
  providers: [ReceiptsService, PaymentReportsService, { provide: ReceiptStorage, useFactory: () => receiptStorageFromEnv() }],
  exports: [ReceiptStorage],
})
export class ReceiptsModule {}
