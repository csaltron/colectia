import { ConsoleMailer, mailerFromEnv, SmtpMailer } from './mailer.js';
import { invitationEmail, loginEmail } from './templates.js';
import { LocalReceiptStorage, receiptStorageFromEnv, GcsReceiptStorage } from '../storage/storage.js';

describe('mailerFromEnv', () => {
  it('usa consola en desarrollo', () => {
    expect(mailerFromEnv({ NODE_ENV: 'development' })).toBeInstanceOf(ConsoleMailer);
  });
  it('rechaza consola en producción', () => {
    expect(() => mailerFromEnv({ NODE_ENV: 'production' })).toThrow(/no se permite/);
  });
  it('exige variables SMTP', () => {
    expect(() => mailerFromEnv({ MAIL_DRIVER: 'smtp', SMTP_HOST: 'h' })).toThrow(/SMTP_USER/);
    expect(
      mailerFromEnv({ MAIL_DRIVER: 'smtp', SMTP_HOST: 'h', SMTP_USER: 'u', SMTP_PASS: 'p', MAIL_FROM: 'a@b.cl' }),
    ).toBeInstanceOf(SmtpMailer);
  });
});

describe('plantillas de correo', () => {
  it('escapa el nombre del curso en el HTML', () => {
    const m = invitationEmail('x@y.cl', 'https://app/invitacion?token=t', '<b>4°A</b>', 'Colegio', null);
    expect(m.html).toContain('&lt;b&gt;4°A&lt;/b&gt;');
    expect(m.html).not.toContain('<b>4°A</b>');
  });
  it('muestra quién invita, sin un nombre que traiga enlaces', () => {
    const invite = (name: string) => invitationEmail('x@y.cl', 'https://app/i', '4°A', 'Colegio', { name, email: 'ana@y.cl' }).text;
    expect(invite('Ana Pérez')).toContain('Ana Pérez (ana@y.cl) te invitó');
    expect(invite('Gana en premio.com')).not.toContain('premio.com');
  });
  it('incluye el enlace en texto plano', () => {
    expect(loginEmail('x@y.cl', 'https://app/auth/verify?token=abc').text).toContain('token=abc');
  });
});

describe('receiptStorageFromEnv', () => {
  it('local en desarrollo, prohibido en producción', () => {
    expect(receiptStorageFromEnv({})).toBeInstanceOf(LocalReceiptStorage);
    expect(() => receiptStorageFromEnv({ NODE_ENV: 'production' })).toThrow(/no se permite/);
    expect(receiptStorageFromEnv({ NODE_ENV: 'production', ALLOW_EPHEMERAL_STORAGE: 'true' })).toBeInstanceOf(LocalReceiptStorage);
    expect(() => receiptStorageFromEnv({ NODE_ENV: 'production', ALLOW_EPHEMERAL_STORAGE: '1' })).toThrow(/no se permite/);
  });
  it('gcs exige bucket', () => {
    expect(() => receiptStorageFromEnv({ STORAGE_DRIVER: 'gcs' })).toThrow(/GCS_BUCKET/);
    expect(receiptStorageFromEnv({ STORAGE_DRIVER: 'gcs', GCS_BUCKET: 'b' })).toBeInstanceOf(GcsReceiptStorage);
  });
});
