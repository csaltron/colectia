import { Global, Module } from '@nestjs/common';
import { Mailer, mailerFromEnv } from './mailer.js';

@Global()
@Module({ providers: [{ provide: Mailer, useFactory: () => mailerFromEnv() }], exports: [Mailer] })
export class MailModule {}
