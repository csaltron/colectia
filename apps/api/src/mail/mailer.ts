import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Envío de correo transaccional. El proveedor se elige por configuración (MAIL_DRIVER)
 * para poder cambiarlo sin tocar el resto del código.
 */
export abstract class Mailer {
  abstract send(message: MailMessage): Promise<void>;
}

/** Desarrollo: escribe el correo en la consola de la API. */
export class ConsoleMailer extends Mailer {
  private readonly logger = new Logger('Mailer');

  async send(message: MailMessage) {
    this.logger.log(`Correo para ${message.to} | ${message.subject}\n${message.text}`);
  }
}

/** Cualquier proveedor con SMTP (Resend, SES, Brevo, Postmark, etc.). */
export class SmtpMailer extends Mailer {
  private readonly transport: Transporter;
  private readonly from: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    super();
    const required = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const;
    const missing = required.filter((k) => !env[k]);
    if (missing.length) throw new Error(`Faltan variables de correo: ${missing.join(', ')}`);
    const port = Number(env.SMTP_PORT ?? 465);
    this.transport = createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });
    this.from = env.MAIL_FROM!;
  }

  async send(message: MailMessage) {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}

export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
  const driver = env.MAIL_DRIVER ?? 'console';
  if (driver === 'smtp') return new SmtpMailer(env);
  if (driver === 'console') {
    if (env.NODE_ENV === 'production') throw new Error('MAIL_DRIVER=console no se permite en producción');
    return new ConsoleMailer();
  }
  throw new Error(`MAIL_DRIVER desconocido: ${driver}`);
}
