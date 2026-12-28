// Corrección de cobros cargados por error: anular, editar y eximir cuotas sin pagos.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal } from './legal.js';

describe('Corrección de cuotas (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `cuo-${email}-${Date.now()}-${Math.random()}`;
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

  it('caso real: un cobro con 4 cuotas de 150.000 por familia se corrige sin SQL', async () => {
    const year = 2031;
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const tEmail = `tes-cuo-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: tEmail } });
    const t = await login(tEmail);
    const { groupId, periodId } = (await http().post('/groups').set('Cookie', t).send({ schoolName: 'Colegio Cuo', groupName: '5° Básico A', year }).expect(201)).body;
    const fam1 = (await http().post(`/groups/${groupId}/families`).set('Cookie', t).send({ displayName: 'Familia Uno' }).expect(201)).body.id;
    await http().post(`/groups/${groupId}/families`).set('Cookie', t).send({ displayName: 'Familia Dos' }).expect(201);
    const gEmail = `apo-cuo-${stamp}@e2e.cl`;
    const guardian = await prisma.user.create({ data: { email: gEmail } });
    await prisma.membership.create({ data: { userId: guardian.id, groupId, role: 'GUARDIAN', familyId: fam1 } });
    const g = await login(gEmail);

    const dueDates = [`${year}-03-31`, `${year}-04-30`, `${year}-05-31`, `${year}-06-30`];
    await http().post(`/groups/${groupId}/contribution-plans`).set('Cookie', t)
      .send({ periodId, concept: 'Paseo de fin de año', kind: 'MONTHLY', amount: 150_000, dueDates }).expect(201);

    const plans = (await http().get(`/groups/${groupId}/periods/${periodId}/contribution-plans`).set('Cookie', t).expect(200)).body;
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ active: 8, families: 2, dueDates: 4, withMoney: 0 });
    const planId = plans[0].id;

    // El apoderado no corrige cobros.
    await http().get(`/groups/${groupId}/periods/${periodId}/contribution-plans`).set('Cookie', g).expect(403);
    await http().post(`/groups/${groupId}/contribution-plans/${planId}/void`).set('Cookie', g).send({ reason: 'Cargado por error' }).expect(403);

    const list = async () => (await http().get(`/groups/${groupId}/periods/${periodId}/contributions`).set('Cookie', t)).body as {
      id: string; familyId: string; status: string; expectedAmount: number; dueDate: string; voidReason: string | null;
    }[];
    const [paid, ...rest] = (await list()).filter((c) => c.familyId === fam1);

    // Una cuota con pago no se anula, y el cobro completo tampoco: no se toca nada.
    const pay = (await http().post(`/groups/${groupId}/movements`).set('Cookie', t)
      .send({ periodId, type: 'INCOME', amount: 150_000, occurredOn: `${year}-03-10`, description: 'Transferencia', contributionId: paid.id }).expect(201)).body;
    const blocked = await http().post(`/groups/${groupId}/contribution-plans/${planId}/void`).set('Cookie', t).send({ reason: 'Cargado por error' }).expect(422);
    expect(blocked.body.message).toMatch(/No se anuló nada.*Familia Uno/);
    await http().post(`/groups/${groupId}/contributions/${paid.id}/void`).set('Cookie', t).send({ reason: 'Cargado por error' }).expect(422);
    expect((await list()).every((c) => c.status !== 'VOID')).toBe(true);

    // Sin motivo no se anula.
    await http().post(`/groups/${groupId}/contributions/${rest[0].id}/void`).set('Cookie', t).send({ reason: 'x' }).expect(400);
    await http().post(`/groups/${groupId}/contributions/${rest[0].id}/void`).set('Cookie', t).send({ reason: 'Era una sola cuota' }).expect(200);
    await http().post(`/groups/${groupId}/contributions/${rest[0].id}/void`).set('Cookie', t).send({ reason: 'Era una sola cuota' }).expect(422);

    // Editar monto y vencimiento; el vencimiento debe quedar dentro del período.
    await http().post(`/groups/${groupId}/contributions/${rest[1].id}`).set('Cookie', t).send({ expectedAmount: 50_000, reason: 'Monto acordado en reunión' }).expect(200);
    await http().post(`/groups/${groupId}/contributions/${rest[1].id}`).set('Cookie', t).send({ dueDate: `${year + 1}-01-31`, reason: 'Cambio de fecha' }).expect(422);
    await http().post(`/groups/${groupId}/contributions/${rest[1].id}`).set('Cookie', t).send({ dueDate: `${year}-07-15`, reason: 'Cambio de fecha' }).expect(200);

    // Eximir con motivo y quitar la exención.
    await http().post(`/groups/${groupId}/contributions/${rest[2].id}/exempt`).set('Cookie', t).send({ exempt: true }).expect(400);
    await http().post(`/groups/${groupId}/contributions/${rest[2].id}/exempt`).set('Cookie', t).send({ exempt: true, reason: 'Beca del centro de padres' }).expect(200);

    let now = await list();
    expect(now.find((c) => c.id === rest[0].id)).toMatchObject({ status: 'VOID', voidReason: 'Era una sola cuota' });
    expect(now.find((c) => c.id === rest[1].id)).toMatchObject({ expectedAmount: 50_000, dueDate: `${year}-07-15T00:00:00.000Z` });
    expect(now.find((c) => c.id === rest[2].id)?.status).toBe('EXEMPT');
    await http().post(`/groups/${groupId}/contributions/${rest[2].id}/exempt`).set('Cookie', t).send({ exempt: false }).expect(200);
    expect((await list()).find((c) => c.id === rest[2].id)?.status).toBe('PENDING');

    // Anulado el pago, el cobro completo se anula y queda en la bitácora.
    await http().post(`/groups/${groupId}/movements/${pay.id}/void`).set('Cookie', t).send({ reason: 'Pago de un cobro anulado' }).expect(201);
    const res = await http().post(`/groups/${groupId}/contribution-plans/${planId}/void`).set('Cookie', t).send({ reason: 'Cargado por error' }).expect(200);
    expect(res.body.voided).toBe(7);
    now = await list();
    expect(now.every((c) => c.status === 'VOID')).toBe(true);
    const summary = (await http().get(`/groups/${groupId}/periods/${periodId}/summary`).set('Cookie', t)).body;
    expect(summary.collection.expected).toBe(0);
    const actions = (await prisma.auditLog.findMany({ where: { groupId }, select: { action: true } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['contribution.void', 'contribution.update', 'contribution.exempt', 'contribution.unexempt', 'plan.void']));
    await http().post(`/groups/${groupId}/contribution-plans/${planId}/void`).set('Cookie', t).send({ reason: 'Cargado por error' }).expect(422);
  });
});
