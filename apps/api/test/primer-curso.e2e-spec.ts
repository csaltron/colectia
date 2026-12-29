// Creación abierta: cualquier cuenta crea un primer curso con prueba; lo demás se pide a Colectia.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { hashToken } from '../src/auth/tokens.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { acceptLegal } from './legal.js';

const DAY = 24 * 60 * 60 * 1000;

describe('Primer curso libre (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let failMail = false;
  const sent: MailMessage[] = [];
  const run = `${Date.now()}`;
  const admin = `plat-pc-${run}@e2e.cl`;
  const http = () => request(app.getHttpServer());
  const mail = (n: string) => `${n}-pc-${run}@e2e.cl`;

  async function login(email: string): Promise<string> {
    const token = `pc-${email}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return acceptLegal(app, (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0]);
  }
  const create = (cookie: string, groupName: string, schoolName = `Colegio ${run}`) =>
    http().post('/groups').set('Cookie', cookie).send({ schoolName, groupName, year: 2041 });
  const access = async (cookie: string) => (await http().get('/me/course-creation').set('Cookie', cookie).expect(200)).body;
  const ask = (cookie: string, body: object) => http().post('/me/plan-requests').set('Cookie', cookie).send(body);
  const review = (cookie: string, id: string, decision: string) => http().post(`/platform/plan-requests/${id}/review`).set('Cookie', cookie).send({ decision });

  beforeAll(async () => {
    process.env.COURSE_CREATION = 'trial';
    process.env.PLATFORM_ADMINS = admin;
    const mailer = {
      send: async (m: MailMessage) => {
        if (failMail) throw new Error('sin correo');
        sent.push(m);
      },
    };
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailer).compile();
    app = mod.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  it('crea uno solo, con 60 días de prueba, y avisa a Colectia sin datos de la persona', async () => {
    const email = mail('uno');
    const c = await login(email);
    expect(await access(c)).toMatchObject({ allowed: true, limit: 1, selfService: true });
    const [a, b] = await Promise.all([create(c, '1° A'), create(c, '1° B')]);
    expect([a.status, b.status].sort()).toEqual([201, 403]);
    const { groupId } = (a.status === 201 ? a : b).body;
    const g = await prisma.group.findUniqueOrThrow({ where: { id: groupId } });
    expect(g.trialEndsAt.getTime() - g.createdAt.getTime()).toBe(60 * DAY);
    expect(g.founder).toBe(false);
    const notices = sent.filter((m) => m.to === admin && m.subject === 'Se creó un curso en Colectia');
    expect(notices).toHaveLength(1);
    expect(JSON.stringify(notices)).not.toContain(email);
    const mine = (await http().get('/me/groups').set('Cookie', c).expect(200)).body;
    expect(mine[0]).toMatchObject({ founder: false, trialEndsAt: g.trialEndsAt.toISOString() });
  });

  it('no admite enlaces en el nombre del curso ni del colegio', async () => {
    const c = await login(mail('enlace'));
    await create(c, 'Gana en premio.com').expect(400);
    await create(c, '1° A', 'https://estafa.example').expect(400);
  });

  it('pide otro curso, se aprueba y queda con cupo; la respuesta llega aunque ya tuviera permiso', async () => {
    const a = await login(admin);
    const email = mail('dos');
    const c = await login(email);
    await ask(c, { kind: 'MORE_COURSES', message: 'Quiero crear otro curso' }).expect(409); // aún puede crear uno
    await create(c, '2° A').expect(201);
    for (const n of [2, 3]) {
      const r = (await ask(c, { kind: 'MORE_COURSES', message: 'Soy tesorera de otro curso' }).expect(201)).body;
      await ask(c, { kind: 'MORE_COURSES', message: 'Soy tesorera de otro curso' }).expect(409);
      await review(c, r.id, 'APPROVE').expect(403);
      expect((await review(a, r.id, 'APPROVE').expect(200)).body).toEqual({ emailSent: true });
      await review(a, r.id, 'APPROVE').expect(409);
      expect(await access(c)).toMatchObject({ allowed: true, limit: n, used: n - 1, selfService: false });
      await create(c, `2° ${n}`).expect(201);
    }
    expect(sent.filter((m) => m.to === email && m.subject.startsWith('Ya puedes crear tu curso'))).toHaveLength(2);
  });

  it('rechazar avisa, y si el correo falla lo informa', async () => {
    const a = await login(admin);
    const email = mail('rechazo');
    const c = await login(email);
    await create(c, '3° A').expect(201);
    const r = (await ask(c, { kind: 'MORE_COURSES', message: 'Quiero otro curso más' }).expect(201)).body;
    failMail = true;
    expect((await review(a, r.id, 'REJECT').expect(200)).body).toEqual({ emailSent: false });
    failMail = false;
    expect(await access(c)).toMatchObject({ allowed: false, reason: 'LIMIT_REACHED' });
  });

  it('al quitar el permiso no crea ninguno', async () => {
    const a = await login(admin);
    const email = mail('revocado');
    const grant = (await http().post('/platform/creators').set('Cookie', a).send({ email }).expect(201)).body;
    await http().delete(`/platform/creators/${grant.id}`).set('Cookie', a).expect(204);
    const c = await login(email);
    await create(c, '4° A').expect(403);
    // Pide acceso y habilitarla a mano responde la solicitud.
    await ask(c, { kind: 'MORE_COURSES', message: 'Necesito crear mi curso' }).expect(201);
    await http().post('/platform/creators').set('Cookie', a).send({ email, maxGroups: 1 }).expect(201);
    expect((await http().get('/me/plan-requests').set('Cookie', c).expect(200)).body[0].status).toBe('APPROVED');
    expect(sent.some((m) => m.to === email && m.subject.startsWith('Ya puedes'))).toBe(true);
  });

  it('plan de pago: lo pide solo la administración del curso, y se borra con la cuenta', async () => {
    const a = await login(admin);
    const c = await login(mail('pago'));
    const other = await login(mail('ajeno'));
    const { groupId } = (await create(c, '5° A').expect(201)).body;
    await ask(other, { kind: 'PAID_PLAN', groupId }).expect(403);
    const r = (await ask(c, { kind: 'PAID_PLAN', groupId, message: 'texto privado' }).expect(201)).body;
    await ask(c, { kind: 'PAID_PLAN', groupId }).expect(409);
    const list = (await http().get('/platform/plan-requests').set('Cookie', a).expect(200)).body as { id: string }[];
    expect(list.find((x) => x.id === r.id)).toMatchObject({ kind: 'PAID_PLAN', message: 'texto privado', group: { name: '5° A' } });
    expect(JSON.stringify(sent)).not.toContain('texto privado');
    expect((await review(a, r.id, 'APPROVE').expect(200)).body).toEqual({ emailSent: null });
    // Eliminar una cuenta borra sus solicitudes (cuenta sin cursos, para no topar con otros bloqueos).
    await http().post('/platform/creators').set('Cookie', a).send({ email: mail('borra'), maxGroups: 1 }).expect(201);
    const d = await login(mail('borra'));
    const user = await prisma.user.findUniqueOrThrow({ where: { email: mail('borra') } });
    await prisma.planRequest.create({ data: { kind: 'MORE_COURSES', userId: user.id, message: 'por borrar' } });
    await http().post('/auth/me/deletion').set('Cookie', d).send({ confirmation: mail('borra') }).expect(204);
    expect(await prisma.planRequest.count({ where: { userId: user.id } })).toBe(0);
  });

  it('fundadores: máximo dos, solo los marca la plataforma y no piden plan', async () => {
    const a = await login(admin);
    await prisma.group.updateMany({ data: { founder: false } });
    const ids: string[] = [];
    const owners: string[] = [];
    for (const n of ['a', 'b', 'c']) {
      const c = await login(mail(`fund-${n}`));
      owners.push(c);
      ids.push((await create(c, '6° A').expect(201)).body.groupId);
    }
    const mark = (cookie: string, id: string, founder: boolean) => http().post(`/platform/groups/${id}/founder`).set('Cookie', cookie).send({ founder });
    await mark(owners[0], ids[0], true).expect(403);
    await mark(a, ids[0], true).expect(204);
    await mark(a, ids[1], true).expect(204);
    await mark(a, ids[2], true).expect(409);
    await ask(owners[0], { kind: 'PAID_PLAN', groupId: ids[0] }).expect(409);
    const groups = (await http().get('/platform/groups').set('Cookie', a).expect(200)).body as { id: string }[];
    expect(groups.find((g) => g.id === ids[0])).toMatchObject({ founder: true, repeated: true });
    await mark(a, ids[0], false).expect(204);
    await mark(a, ids[2], true).expect(204);
  });

  it('la invitación dice quién invita y tiene tope diario, también con envíos simultáneos', async () => {
    const email = mail('invita');
    const c = await login(email);
    const { groupId } = (await create(c, '7° A').expect(201)).body;
    const invite = (n: number | string) => http().post(`/groups/${groupId}/invitations`).set('Cookie', c).send({ email: mail(`inv-${n}`), role: 'BOARD' });
    await invite('x').expect(201);
    const m = sent.find((s) => s.to === mail('inv-x'))!;
    expect(m.text).toContain(email);
    const token = /token=([\w-]+)/.exec(m.text)![1];
    expect((await http().get(`/invitations/preview?token=${token}`).expect(200)).body.invitedBy).toBe(email);

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.invitation.createMany({
      data: Array.from({ length: 57 }, (_, i) => ({ groupId, email: mail(`old-${i}`), role: 'BOARD' as const, tokenHash: `pc-${run}-${i}`, invitedById: user.id, expiresAt: new Date() })),
    });
    const statuses = (await Promise.all([1, 2, 3, 4, 5].map(invite))).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 429, 429, 429]);

    // Al importar, las familias se crean igual y se informa cuántas invitaciones faltan.
    const csv = `Familia;Correo apoderado\nFamilia Uno;${mail('f1')}\nFamilia Dos;${mail('f2')}\n`;
    const res = await http().post(`/groups/${groupId}/families/import`).set('Cookie', c).field('invite', 'true').attach('file', Buffer.from(csv), 'f.csv').expect(200);
    expect(res.body).toMatchObject({ created: 2, invited: 0, notInvited: 2 });

    // Pasado un día vuelve a haber cupo.
    await prisma.invitation.updateMany({ where: { groupId }, data: { createdAt: new Date(Date.now() - 2 * DAY) } });
    await invite('manana').expect(201);
  });
});
