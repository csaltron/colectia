/**
 * Soporte: eliminar datos personales a pedido (docs/soporte.md). Lo normal es que cada persona
 * elimine su cuenta desde la app y que el administrador del curso elimine los de una familia.
 *
 *   node dist/support/delete-data.js --email <correo> --by <tu correo> --reason "<motivo sin nombres>"
 *   node dist/support/delete-data.js --user <id>   ...   (repetir tras restaurar un respaldo)
 *   node dist/support/delete-data.js --family <id> ...
 *
 * --override levanta solo el bloqueo por haber registrado dinero en un período abierto.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { PlatformService, SUPPORT_ACTOR_ID } from '../platform/platform.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PrivacyService } from '../privacy/privacy.service.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    user: { type: 'string' },
    family: { type: 'string' },
    by: { type: 'string' },
    reason: { type: 'string' },
    override: { type: 'boolean', default: false },
  },
});
const reason = values.reason?.trim();
const targets = [values.email, values.user, values.family].filter(Boolean);
if (targets.length !== 1 || !values.by || !reason || reason.length < 10) {
  console.error('Uso: (--email <correo> | --user <id> | --family <id>) --by <tu correo> --reason "<motivo de al menos 10 caracteres, sin nombres>" [--override]');
  process.exit(2);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'error', 'warn'] });
try {
  const platform = app.get(PlatformService);
  platform.assertPlatformAdmin(values.by);
  const prisma = app.get(PrismaService);
  const privacy = app.get(PrivacyService);
  if (values.family) {
    const family = await prisma.family.findUnique({ where: { id: values.family }, select: { groupId: true } });
    if (!family) throw new Error(`No existe la familia ${values.family}`);
    const res = await privacy.anonymizeFamily(family.groupId, SUPPORT_ACTOR_ID, values.family, null);
    await platform.record(values.by, 'support.anonymize_family', { groupId: family.groupId, reason, data: { familyId: values.family } });
    console.log(`Datos eliminados. La familia quedó como «${res.displayName}».`);
  } else {
    const user = await prisma.user.findFirst({ where: values.user ? { id: values.user } : { email: values.email!.trim().toLowerCase() }, select: { id: true } });
    if (!user) throw new Error('No existe esa cuenta.');
    await privacy.deleteAccount(user.id, { by: values.by, reason, override: values.override });
    console.log(`Cuenta ${user.id} eliminada.`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await app.close();
}
