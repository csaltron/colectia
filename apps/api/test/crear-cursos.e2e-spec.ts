// M-18: solo cuentas habilitadas crean cursos; el tope por cuenta prepara los planes.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal } from './legal.js';
import { GroupsService } from '../src/groups/groups.service.js';
import { PlatformService, SUPPORT_ACTOR_ID } from '../src/platform/platform.service.js';

describe('Quién crea cursos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = Date.now();
  const admin = `plataforma-${run}@e2e.cl`;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `cc-${email}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return acceptLegal(app, (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0]);
  }
  const course = (n: number) => ({ schoolName: 'Colegio CC', groupName: `${n}° Básico CC`, year: 2040 });

  beforeAll(async () => {
    process.env.COURSE_CREATION_OPEN = 'false';
    process.env.PLATFORM_ADMINS = ` ${admin.toUpperCase()} , otro@e2e.cl`;
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('una cuenta sin permiso no crea cursos ni administra permisos', async () => {
    const c = await login(`apoderado-${run}@e2e.cl`);
    const access = (await http().get('/me/course-creation').set('Cookie', c).expect(200)).body;
    expect(access).toMatchObject({ allowed: false, reason: 'NOT_AUTHORIZED', isPlatformAdmin: false });
    const res = await http().post('/groups').set('Cookie', c).send(course(1)).expect(403);
    expect(res.body.message).toMatch(/no está habilitada/);
    await http().get('/platform/creators').set('Cookie', c).expect(403);
    await http().post('/platform/creators').set('Cookie', c).send({ email: `apoderado-${run}@e2e.cl` }).expect(403);
  });

  it('el administrador de la plataforma crea cursos y otorga permisos con tope', async () => {
    const a = await login(admin);
    expect((await http().get('/me/course-creation').set('Cookie', a).expect(200)).body).toMatchObject({ allowed: true, limit: null, isPlatformAdmin: true });
    const { groupId } = (await http().post('/groups').set('Cookie', a).send(course(2)).expect(201)).body;
    expect((await prisma.group.findUniqueOrThrow({ where: { id: groupId } })).createdById).toBeTruthy();

    const email = `directiva-${run}@e2e.cl`;
    const grant = (await http().post('/platform/creators').set('Cookie', a).send({ email: email.toUpperCase(), maxGroups: 1, note: 'Directiva 3°A' }).expect(201)).body;
    expect(grant).toMatchObject({ email, maxGroups: 1, source: 'manual' });
    await http().post('/platform/creators').set('Cookie', a).send({ email }).expect(409);
    const list = (await http().get('/platform/creators').set('Cookie', a).expect(200)).body as { email: string }[];
    expect(list.some((g) => g.email === email)).toBe(true);

    const d = await login(email);
    expect((await http().get('/me/course-creation').set('Cookie', d).expect(200)).body).toMatchObject({ allowed: true, limit: 1, used: 0 });
    await http().post('/groups').set('Cookie', d).send(course(3)).expect(201);
    // Tope alcanzado.
    const over = await http().post('/groups').set('Cookie', d).send(course(4)).expect(403);
    expect(over.body.message).toMatch(/máximo/);
    expect((await http().get('/me/course-creation').set('Cookie', d).expect(200)).body).toMatchObject({ allowed: false, reason: 'LIMIT_REACHED', used: 1 });

    // Revocar quita el permiso, pero el curso creado sigue siendo suyo.
    await http().delete(`/platform/creators/${grant.id}`).set('Cookie', a).expect(204);
    await http().delete(`/platform/creators/${grant.id}`).set('Cookie', a).expect(404);
    expect((await http().get('/me/course-creation').set('Cookie', d).expect(200)).body).toMatchObject({ allowed: false, reason: 'NOT_AUTHORIZED' });
    expect((await http().get('/me/groups').set('Cookie', d).expect(200)).body).toHaveLength(1);
  });

  it('la plataforma lista cursos solo con datos de operación, y el soporte firma como Colectia', async () => {
    const a = await login(admin);
    const owner = `dueno-${run}@e2e.cl`;
    await http().post('/platform/creators').set('Cookie', a).send({ email: owner }).expect(201);
    const o = await login(owner);
    const { groupId } = (await http().post('/groups').set('Cookie', o).send(course(5)).expect(201)).body;

    const list = (await http().get('/platform/groups').set('Cookie', a).expect(200)).body as Record<string, unknown>[];
    const row = list.find((g) => g.id === groupId)!;
    expect(row).toMatchObject({ name: '5° Básico CC', school: 'Colegio CC', families: 0, members: 1, period: { year: 2040, status: 'OPEN' } });
    expect(row.creator).toMatchObject({ email: owner });
    expect(row.admins).toEqual([{ email: owner, name: null }]);
    // Nada financiero en la respuesta.
    expect(JSON.stringify(row)).not.toMatch(/amount|balance|movement|openingBalance/i);
    // El admin de plataforma no es miembro ni ve el curso.
    await http().get(`/groups/${groupId}/admin`).set('Cookie', a).expect(403);
    await http().get('/platform/groups').set('Cookie', o).expect(403);

    // Procedimiento de soporte (lo que hace el script): invitación firmada por Colectia.
    const nuevo = `nuevo-admin-${run}@e2e.cl`;
    const inv = await app.get(GroupsService).invite(groupId, SUPPORT_ACTOR_ID, nuevo, 'ADMIN');
    await app.get(PlatformService).record(admin, 'support.invite_admin', { groupId, reason: 'El admin anterior dejó el curso', data: { email: nuevo } });
    const log = (await http().get(`/groups/${groupId}/audit`).set('Cookie', o).expect(200)).body;
    const entry = log.entries.find((i: { action: string }) => i.action === 'invitation.create');
    expect(entry.actor).toMatchObject({ id: SUPPORT_ACTOR_ID, name: 'Colectia' });
    expect(JSON.stringify(log)).not.toContain(admin);
    const p = await prisma.platformAuditLog.findFirstOrThrow({ where: { groupId, action: 'support.invite_admin' } });
    expect(p).toMatchObject({ actorEmail: admin, reason: 'El admin anterior dejó el curso' });
    expect(inv.id).toBeTruthy();
  });
});
