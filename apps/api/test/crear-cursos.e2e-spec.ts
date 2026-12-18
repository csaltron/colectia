// M-18: solo cuentas habilitadas crean cursos; el tope por cuenta prepara los planes.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';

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
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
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
});
