import { Module } from '@nestjs/common';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { RemindersController } from './reminders.controller.js';
import { RemindersService } from './reminders.service.js';

@Module({ imports: [PrivacyModule], controllers: [RemindersController], providers: [RemindersService] })
export class RemindersModule {}
