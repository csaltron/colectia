import { Global, Module } from '@nestjs/common';
import { FileCleanupService } from './file-cleanup.service.js';
import { ReceiptStorage, receiptStorageFromEnv } from './storage.js';

@Global()
@Module({
  providers: [{ provide: ReceiptStorage, useFactory: () => receiptStorageFromEnv() }, FileCleanupService],
  exports: [ReceiptStorage, FileCleanupService],
})
export class StorageModule {}
