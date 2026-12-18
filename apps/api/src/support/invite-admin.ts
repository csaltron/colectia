/**
 * Soporte (M-41): invitar un administrador a un curso que quedó sin quien lo gestione.
 * No hay botón en la app a propósito: es el permiso más delicado de la plataforma.
 * Procedimiento completo en docs/soporte.md.
 *
 *   node dist/support/invite-admin.js --group <id> --email <correo> --by <tu correo> --reason "<motivo>"
 *
 * El curso ve en su bitácora «Colectia invitó a una persona»; quién lo hizo y el motivo
 * quedan solo en el historial de la plataforma (PlatformAuditLog).
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { GroupsService } from '../groups/groups.service.js';
import { PlatformService, SUPPORT_ACTOR_ID } from '../platform/platform.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

if (existsSync('.env')) process.loadEnvFile('.env');

const { values } = parseArgs({
  options: { group: { type: 'string' }, email: { type: 'string' }, by: { type: 'string' }, reason: { type: 'string' } },
});
const email = values.email?.trim().toLowerCase();
const reason = values.reason?.trim();
if (!values.group || !email || !values.by || !reason || reason.length < 10) {
  console.error('Uso: --group <id> --email <correo> --by <tu correo> --reason "<motivo de al menos 10 caracteres>"');
  process.exit(2);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const platform = app.get(PlatformService);
  platform.assertPlatformAdmin(values.by);
  const prisma = app.get(PrismaService);
  const group = await prisma.group.findUnique({ where: { id: values.group }, select: { id: true, name: true, school: { select: { name: true } } } });
  if (!group) throw new Error(`No existe el curso ${values.group}`);
  const res = await app.get(GroupsService).invite(group.id, SUPPORT_ACTOR_ID, email, 'ADMIN');
  await platform.record(values.by, 'support.invite_admin', { groupId: group.id, reason, data: { email, invitationId: res.id } });
  console.log(`Invitación de administrador enviada a ${email} para ${group.name} (${group.school.name}).`);
  if ('devLink' in res) console.log(`Enlace (solo fuera de producción): ${res.devLink}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await app.close();
}
