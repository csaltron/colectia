import { Module } from '@nestjs/common';
import { ReceiptStorage, receiptStorageFromEnv } from '../storage/storage.js';
import { ReceiptsController } from './receipts.controller.js';
import { ReceiptsService } from './receipts.service.js';

@Module({
  controllers: [ReceiptsController],
  providers: [ReceiptsService, { provide: ReceiptStorage, useFactory: () => receiptStorageFromEnv() }],
})
export class ReceiptsModule {}
