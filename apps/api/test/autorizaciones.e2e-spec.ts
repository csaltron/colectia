// Autorización de datos y términos: se pide tras ingresar y la API no entrega nada antes.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { CURRENT_LEGAL } from './legal.js';

describe('Autorizaciones de datos y términos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `aut-${email}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  }
  const newEmail = () => `aut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@e2e.cl`;
  const pending = async (cookie: string) => (await http().get('/auth/me').set('Cookie', cookie).expect(200)).body.pendingLegal;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue({ send: async () => undefined })
      .compile();
    app = mod.createNestApplication();
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });

  it('una cuenta nueva no usa nada hasta aceptar; al aceptar queda la constancia', async () => {
    const email = newEmail();
    const cookie = await login(email);
    expect(await pending(cookie)).toEqual([{ document: 'privacy', renewal: false }, { document: 'terms', renewal: false }]);
    for (const path of ['/me/groups', '/me/course-creation']) {
      const res = await http().get(path).set('Cookie', cookie).expect(403);
      expect(res.body.code).toBe('LEGAL_ACCEPTANCE_REQUIRED');
    }
    await http().post('/groups').set('Cookie', cookie).send({ schoolName: 'Colegio', groupName: 'Curso', year: 2033 }).expect(403);

    await http().post('/auth/me/legal').set('Cookie', cookie).send({ ...CURRENT_LEGAL, terms: 'otra-version' }).expect(400);
    await http().post('/auth/me/legal').set('Cookie', cookie).send({}).expect(400);
    await http().post('/auth/me/legal').set('Cookie', cookie).send({ privacy: CURRENT_LEGAL.privacy }).expect(204);
    await http().get('/me/groups').set('Cookie', cookie).expect(403);
    await http().post('/auth/me/legal').set('Cookie', cookie).send({ terms: CURRENT_LEGAL.terms }).expect(204);
    await http().get('/me/groups').set('Cookie', cookie).expect(200);

    const user = () => prisma.user.findUniqueOrThrow({ where: { email }, include: { consents: true, termsAcceptances: true } });
    const first = await user();
    expect(first.consents.map((c) => c.policyVersion)).toEqual([CURRENT_LEGAL.privacy]);
    expect(first.termsAcceptances.map((t) => t.termsVersion)).toEqual([CURRENT_LEGAL.terms]);
    // Repetir no cambia la fecha.
    await http().post('/auth/me/legal').set('Cookie', cookie).send(CURRENT_LEGAL).expect(204);
    expect(await user()).toEqual(first);
  });

  it('con una versión anterior aceptada se pide la nueva y se conservan ambas', async () => {
    const email = newEmail();
    const user = await prisma.user.create({ data: { email, consents: { create: { policyVersion: 'anterior' } } } });
    const cookie = await login(email);
    expect(await pending(cookie)).toEqual([{ document: 'privacy', renewal: true }, { document: 'terms', renewal: false }]);
    await http().get('/me/groups').set('Cookie', cookie).expect(403);
    await http().post('/auth/me/legal').set('Cookie', cookie).send(CURRENT_LEGAL).expect(204);
    expect(await pending(cookie)).toEqual([]);
    expect(await prisma.consent.count({ where: { userId: user.id } })).toBe(2);
  });

  it('quien no acepta puede salir y eliminar su cuenta', async () => {
    const email = newEmail();
    const cookie = await login(email);
    await http().get('/auth/me/deletion').set('Cookie', cookie).expect(200);
    await http().post('/auth/me/deletion').set('Cookie', cookie).send({ confirmation: email }).expect(204);
    await http().post('/auth/logout').set('Cookie', await login(newEmail())).expect(204);
  });

  it('sin sesión no se acepta nada', async () => {
    await http().post('/auth/me/legal').send(CURRENT_LEGAL).expect(401);
  });
});
