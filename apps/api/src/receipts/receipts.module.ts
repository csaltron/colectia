import { Module } from '@nestjs/common';
import { LocalReceiptStorage, ReceiptStorage } from '../storage/storage.js';
import { ReceiptsController } from './receipts.controller.js';
import { ReceiptsService } from './receipts.service.js';

@Module({
  controllers: [ReceiptsController],
  // TODO(despliegue): GcsReceiptStorage cuando exista el bucket en GCP.
  providers: [ReceiptsService, { provide: ReceiptStorage, useClass: LocalReceiptStorage }],
})
export class ReceiptsModule {}
