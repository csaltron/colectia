// Una familia que llega después de creado un cobro se suma a él sin duplicar cuotas.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal } from './legal.js';

describe('Familias nuevas en cobros existentes (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `fn-${email}-${Date.now()}-${Math.random()}`;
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

  it('suma una familia nueva solo a las cuotas elegidas, con el monto corregido del cobro', async () => {
    const year = 2032;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const tEmail = `tes-fn-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: tEmail } });
    const t = await login(tEmail);
    const { groupId, periodId } = (await http().post('/groups').set('Cookie', t).send({ schoolName: 'Colegio FN', groupName: '6° Básico B', year }).expect(201)).body;
    await http().post(`/groups/${groupId}/families`).set('Cookie', t).send({ displayName: 'Familia Antigua' }).expect(201);
    await http().post(`/groups/${groupId}/families`).set('Cookie', t).send({ displayName: 'Familia Segunda' }).expect(201);
    const dueDates = [`${year}-03-31`, `${year}-04-30`, `${year}-05-31`];
    await http().post(`/groups/${groupId}/contribution-plans`).set('Cookie', t).send({ periodId, concept: 'Cuota mensual', kind: 'MONTHLY', amount: 10_000, dueDates }).expect(201);
    const planId = (await http().get(`/groups/${groupId}/periods/${periodId}/contribution-plans`).set('Cookie', t).expect(200)).body[0].id;

    // Corrección puntual del vencimiento de abril de la familia antigua: no cambia la cuota del cobro.
    const antiguas = (await http().get(`/groups/${groupId}/periods/${periodId}/contributions`).set('Cookie', t)).body as { id: string; dueDate: string }[];
    expect(antiguas).toHaveLength(6);
    const abril = antiguas.find((c) => c.dueDate.startsWith(`${year}-04`))!;
    await http().post(`/groups/${groupId}/contributions/${abril.id}`).set('Cookie', t).send({ dueDate: `${year}-04-15`, reason: 'Pidió otra fecha' }).expect(200);

    const nueva = (await http().post(`/groups/${groupId}/families`).set('Cookie', t).send({ displayName: 'Familia Nueva' }).expect(201)).body.id;
    // Aviso en Miembros: los cobros con cuotas por vencer que no tienen a la familia nueva.
    // Año 2032: todas las cuotas están por vencer.
    const avisos = (await http().get(`/groups/${groupId}/periods/${periodId}/plans-missing-families`).set('Cookie', t).expect(200)).body;
    expect(avisos).toEqual([{ planId, concept: 'Cuota mensual', families: [{ id: nueva, displayName: 'Familia Nueva' }] }]);
    const missing = (await http().get(`/groups/${groupId}/contribution-plans/${planId}/missing-families`).set('Cookie', t).expect(200)).body;
    expect(missing.families).toEqual([{ id: nueva, displayName: 'Familia Nueva', missingDueDates: [`${year}-03-31`, `${year}-04-30`, `${year}-05-31`] }]);
    expect(missing.installments).toHaveLength(3);
    expect(missing.installments.every((i: { amount: number }) => i.amount === 10_000)).toBe(true);

    // Un vencimiento que no es del cobro, o una familia que ya lo tiene, se rechaza.
    await http().post(`/groups/${groupId}/contribution-plans/${planId}/families`).set('Cookie', t).send({ familyIds: [nueva], dueDates: [`${year}-06-30`] }).expect(400);
    const antigua = (await prisma.family.findFirst({ where: { groupId, displayName: 'Familia Antigua' } }))!.id;
    await http().post(`/groups/${groupId}/contribution-plans/${planId}/families`).set('Cookie', t).send({ familyIds: [antigua], dueDates: [`${year}-05-31`] }).expect(400);

    // Solo abril y mayo (marzo "vencida" no se le cobra).
    const res = await http().post(`/groups/${groupId}/contribution-plans/${planId}/families`).set('Cookie', t)
      .send({ familyIds: [nueva], dueDates: [missing.installments[1].dueDate, missing.installments[2].dueDate] }).expect(201);
    expect(res.body.generated).toBe(2);
    const deNueva = await prisma.contribution.findMany({ where: { familyId: nueva }, orderBy: { dueDate: 'asc' } });
    expect(deNueva.map((c) => c.dueDate.toISOString().slice(0, 10))).toEqual([`${year}-04-30`, `${year}-05-31`]);
    expect(deNueva.every((c) => c.planId === planId && c.expectedAmount === 10_000)).toBe(true);

    // Repetir no duplica; luego se le puede sumar marzo.
    await http().post(`/groups/${groupId}/contribution-plans/${planId}/families`).set('Cookie', t).send({ familyIds: [nueva], dueDates: [missing.installments[1].dueDate] }).expect(201).expect((r) => expect(r.body.generated).toBe(0));
    const after = (await http().get(`/groups/${groupId}/contribution-plans/${planId}/missing-families`).set('Cookie', t).expect(200)).body;
    expect(after.families).toEqual([{ id: nueva, displayName: 'Familia Nueva', missingDueDates: [`${year}-03-31`] }]);

    // Marzo sigue pendiente y en 2032 aún no vence, así que el aviso se mantiene.
    expect((await http().get(`/groups/${groupId}/periods/${periodId}/plans-missing-families`).set('Cookie', t).expect(200)).body).toHaveLength(1);
    const plans = (await http().get(`/groups/${groupId}/periods/${periodId}/contribution-plans`).set('Cookie', t).expect(200)).body;
    expect(plans[0]).toMatchObject({ active: 8, families: 3 });

    const log = await prisma.auditLog.findFirst({ where: { groupId, action: 'plan.addFamilies' }, orderBy: { createdAt: 'asc' } });
    expect(log?.after).toMatchObject({ concept: 'Cuota mensual', families: ['Familia Nueva'], generated: 2 });

    // El apoderado no puede sumar familias.
    const gEmail = `apo-fn-${stamp}@e2e.cl`;
    const guardian = await prisma.user.create({ data: { email: gEmail } });
    await prisma.membership.create({ data: { userId: guardian.id, groupId, role: 'GUARDIAN', familyId: nueva } });
    const g = await login(gEmail);
    await http().get(`/groups/${groupId}/contribution-plans/${planId}/missing-families`).set('Cookie', g).expect(403);
    await http().get(`/groups/${groupId}/periods/${periodId}/plans-missing-families`).set('Cookie', g).expect(403);
    await http().post(`/groups/${groupId}/contribution-plans/${planId}/families`).set('Cookie', g).send({ familyIds: [nueva], dueDates: [`${year}-03-31`] }).expect(403);
  });
});
