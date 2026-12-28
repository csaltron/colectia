// Bitácora: lectura por rol, textos legibles, filtros y paginación.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal } from './legal.js';

describe('Bitácora (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `bit-${email}-${Date.now()}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return acceptLegal(app, (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0]);
  }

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

  it('staff lee la bitácora con frases legibles; el apoderado no', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const aEmail = `adm-bit-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: aEmail, name: 'Ana Admin' } });
    const a = await login(aEmail);
    const { groupId } = (await http().post('/groups').set('Cookie', a).send({ schoolName: 'Colegio Bit', groupName: '7° Básico A', year: 2033 }).expect(201)).body;
    const fam = (await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'soto' }).expect(201)).body;
    await http().post(`/groups/${groupId}/families/${fam.id}`).set('Cookie', a).send({ displayName: 'soto rojas' }).expect(200);
    // Una consulta de comprobante: no aparece por defecto, solo con su filtro.
    await prisma.auditLog.create({ data: { groupId, actorId: (await prisma.user.findUniqueOrThrow({ where: { email: aEmail } })).id, action: 'receipt.view', entity: 'Receipt', entityId: 'x' } });

    const res = (await http().get(`/groups/${groupId}/audit`).set('Cookie', a).expect(200)).body;
    expect(res.entries[0]).toMatchObject({
      action: 'family.rename',
      label: 'Renombró una familia',
      subject: 'Familia Soto Rojas',
      details: ['Nombre: Familia Soto → Familia Soto Rojas'],
      actor: { name: 'Ana Admin', email: aEmail },
    });
    expect(res.entries.map((e: { action: string }) => e.action)).not.toContain('receipt.view');
    const views = (await http().get(`/groups/${groupId}/audit?category=views`).set('Cookie', a).expect(200)).body;
    expect(views.entries.map((e: { action: string }) => e.action)).toEqual(['receipt.view']);

    // Paginación estable.
    const p1 = (await http().get(`/groups/${groupId}/audit?limit=1`).set('Cookie', a).expect(200)).body;
    expect(p1.entries).toHaveLength(1);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = (await http().get(`/groups/${groupId}/audit?limit=1&cursor=${p1.nextCursor}`).set('Cookie', a).expect(200)).body;
    expect(p2.entries[0].id).not.toBe(p1.entries[0].id);
    await http().get(`/groups/${groupId}/audit?category=otra`).set('Cookie', a).expect(400);

    const tEmail = `tes-bit-${stamp}@e2e.cl`;
    const tUser = await prisma.user.create({ data: { email: tEmail } });
    await prisma.membership.create({ data: { userId: tUser.id, groupId, role: 'TREASURER' } });
    await http().get(`/groups/${groupId}/audit`).set('Cookie', await login(tEmail)).expect(200);

    const gEmail = `apo-bit-${stamp}@e2e.cl`;
    const gUser = await prisma.user.create({ data: { email: gEmail } });
    await prisma.membership.create({ data: { userId: gUser.id, groupId, role: 'GUARDIAN', familyId: fam.id } });
    await http().get(`/groups/${groupId}/audit`).set('Cookie', await login(gEmail)).expect(403);
  });
});
