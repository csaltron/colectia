// Prueba de punta a punta contra PostgreSQL real (DATABASE_URL).
// Cubre: enlace mágico, plan de cuotas, pago parcial, sobrepago rechazado,
// anulación con bitácora, saldo y visibilidad del apoderado.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal, CURRENT_LEGAL } from './legal.js';

describe('Colectia API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let groupId: string;
  let periodId: string;
  let familyIds: string[];

  async function login(email: string): Promise<string> {
    const token = `test-token-${email}-${Date.now()}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await request(app.getHttpServer()).post('/auth/verify').send({ token }).expect(204);
    const cookie = res.headers['set-cookie'] as unknown as string[];
    // El enlace es de un solo uso.
    await request(app.getHttpServer()).post('/auth/verify').send({ token }).expect(401);
    return acceptLegal(app, cookie[0].split(';')[0]);
  }

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
    prisma = app.get(PrismaService);

    const org = await prisma.organization.create({ data: { name: 'Org e2e' } });
    const school = await prisma.school.create({ data: { organizationId: org.id, name: 'Colegio e2e' } });
    const group = await prisma.group.create({ data: { schoolId: school.id, name: 'Curso e2e' } });
    groupId = group.id;
    periodId = (await prisma.period.create({ data: { groupId, year: 2027, openingBalance: 50_000 } })).id;
    familyIds = [];
    for (const n of ['Familia 1', 'Familia 2']) familyIds.push((await prisma.family.create({ data: { groupId, displayName: n } })).id);
    await prisma.category.create({ data: { groupId, type: 'EXPENSE', name: 'Materiales' } });

    const treasurer = await prisma.user.create({ data: { email: `tesorero-${groupId}@e2e.cl` } });
    const guardian = await prisma.user.create({ data: { email: `apoderado-${groupId}@e2e.cl` } });
    await prisma.membership.create({ data: { userId: treasurer.id, groupId, role: 'TREASURER' } });
    await prisma.membership.create({ data: { userId: guardian.id, groupId, role: 'GUARDIAN', familyId: familyIds[0] } });
  });

  afterAll(async () => {
    await app.close();
  });

  it('registro: el nombre pedido con el enlace queda en la cuenta nueva', async () => {
    const email = `registro-${Date.now()}@e2e.cl`;
    await request(app.getHttpServer()).post('/auth/request').send({ email, name: 'X' }).expect(400);
    await request(app.getHttpServer()).post('/auth/request').send({ email, name: '  Camila Rojas  ' }).expect(202);
    const stored = await prisma.loginToken.findFirst({ where: { email } });
    expect(stored?.name).toBe('Camila Rojas');
    const token = `test-token-registro-${Date.now()}`;
    await prisma.loginToken.create({ data: { email, name: 'Camila Rojas', tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    await request(app.getHttpServer()).post('/auth/verify').send({ token }).expect(204);
    expect((await prisma.user.findUnique({ where: { email } }))?.name).toBe('Camila Rojas');
    // Un registro posterior no pisa un nombre ya guardado.
    const token2 = `test-token-registro2-${Date.now()}`;
    await prisma.loginToken.create({ data: { email, name: 'Otro Nombre', tokenHash: hashToken(token2), expiresAt: new Date(Date.now() + 60_000) } });
    await request(app.getHttpServer()).post('/auth/verify').send({ token: token2 }).expect(204);
    expect((await prisma.user.findUnique({ where: { email } }))?.name).toBe('Camila Rojas');
  });

  it('flujo completo del tesorero y vista del apoderado', async () => {
    const http = () => request(app.getHttpServer());
    const tCookie = await login(`tesorero-${groupId}@e2e.cl`);
    const gCookie = await login(`apoderado-${groupId}@e2e.cl`);

    await http().get('/auth/me').expect(401);
    const me = await http().get('/auth/me').set('Cookie', tCookie).expect(200);
    expect(me.body).toHaveProperty('name');
    // Cerrar sesión invalida la cookie.
    const extra = await login(`tesorero-${groupId}@e2e.cl`);
    await http().post('/auth/logout').set('Cookie', extra).expect(204);
    await http().get('/auth/me').set('Cookie', extra).expect(401);
    await http().get('/auth/me').set('Cookie', tCookie).expect(200);

    // Plan: cuota mensual de 10.000 en marzo y abril para 2 familias = 4 aportes.
    const plan = await http()
      .post(`/groups/${groupId}/contribution-plans`)
      .set('Cookie', tCookie)
      .send({ periodId, concept: 'Cuota mensual', kind: 'MONTHLY', amount: 10_000, dueDates: ['2027-03-31', '2027-04-30'] })
      .expect(201);
    expect(plan.body.generated).toBe(4);

    // El apoderado no puede crear planes.
    await http()
      .post(`/groups/${groupId}/contribution-plans`)
      .set('Cookie', gCookie)
      .send({ periodId, concept: 'X', kind: 'MONTHLY', amount: 1000, dueDates: ['2027-03-31'] })
      .expect(403);

    const all = await http().get(`/groups/${groupId}/periods/${periodId}/contributions`).set('Cookie', tCookie).expect(200);
    expect(all.body).toHaveLength(4);
    const target = all.body.find((c: { familyId: string }) => c.familyId === familyIds[0]);

    // Pago parcial de 4.000.
    const pay = await http()
      .post(`/groups/${groupId}/movements`)
      .set('Cookie', tCookie)
      .send({ periodId, type: 'INCOME', amount: 4_000, occurredOn: '2027-03-05', description: 'Transferencia', contributionId: target.id })
      .expect(201);

    // Sobrepago rechazado (pendiente = 6.000).
    const over = await http()
      .post(`/groups/${groupId}/movements`)
      .set('Cookie', tCookie)
      .send({ periodId, type: 'INCOME', amount: 7_000, occurredOn: '2027-03-06', description: 'Transferencia', contributionId: target.id })
      .expect(422);
    expect(over.body.code).toBe('OVERPAYMENT');

    // Egreso con categoría.
    const cat = await prisma.category.findFirstOrThrow({ where: { groupId, type: 'EXPENSE' } });
    await http()
      .post(`/groups/${groupId}/movements`)
      .set('Cookie', tCookie)
      .send({ periodId, type: 'EXPENSE', amount: 15_000, occurredOn: '2027-03-10', description: 'Cartulinas', categoryId: cat.id })
      .expect(201);

    const outside = await http()
      .post(`/groups/${groupId}/movements`)
      .set('Cookie', tCookie)
      .send({ periodId, type: 'EXPENSE', amount: 1_000, occurredOn: '2026-12-15', description: 'Fuera de período', categoryId: cat.id })
      .expect(422);
    expect(outside.body.code).toBe('DATE_OUTSIDE_PERIOD');

    let summary = await http().get(`/groups/${groupId}/periods/${periodId}/summary`).set('Cookie', gCookie).expect(200);
    expect(summary.body.balance).toBe(50_000 + 4_000 - 15_000);
    expect(summary.body.collection).toMatchObject({ expected: 40_000, collected: 4_000, pending: 36_000, collectionRate: 10 });

    // El apoderado solo ve los aportes de su familia, con estado derivado.
    const own = await http().get(`/groups/${groupId}/periods/${periodId}/contributions`).set('Cookie', gCookie).expect(200);
    expect(own.body).toHaveLength(2);
    expect(own.body.every((c: { familyId: string }) => c.familyId === familyIds[0])).toBe(true);
    expect(own.body.find((c: { id: string }) => c.id === target.id).status).toBe('PARTIAL');

    // Anular sin motivo falla; con motivo funciona y queda en bitácora. No se puede anular dos veces.
    await http().post(`/groups/${groupId}/movements/${pay.body.id}/void`).set('Cookie', tCookie).send({ reason: '' }).expect(400);
    await http().post(`/groups/${groupId}/movements/${pay.body.id}/void`).set('Cookie', tCookie).send({ reason: 'Pago duplicado' }).expect(201);
    await http().post(`/groups/${groupId}/movements/${pay.body.id}/void`).set('Cookie', tCookie).send({ reason: 'Pago duplicado' }).expect(422);

    summary = await http().get(`/groups/${groupId}/periods/${periodId}/summary`).set('Cookie', tCookie).expect(200);
    expect(summary.body.balance).toBe(35_000);
    const movements = await http().get(`/groups/${groupId}/periods/${periodId}/movements`).set('Cookie', gCookie).expect(200);
    expect(movements.body.items).toHaveLength(2); // el anulado sigue visible
    const audit = await prisma.auditLog.findMany({ where: { groupId, action: 'movement.void' } });
    expect(audit).toHaveLength(1);

    // Rendición: el apoderado también puede descargarla.
    const pdf = await http().get(`/groups/${groupId}/periods/${periodId}/report.pdf`).set('Cookie', gCookie)
      .buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); })
      .expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await http().get(`/groups/${groupId}/periods/${periodId}/report.xlsx`).query({ from: '2027-03-01', to: '2027-03-31' }).set('Cookie', tCookie)
      .buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); })
      .expect(200);
    expect((xlsx.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    await http().get(`/groups/${groupId}/periods/${periodId}/report.pdf`).query({ from: '2027-05-01', to: '2027-04-01' }).set('Cookie', tCookie).expect(400);

    // Período cerrado no acepta escrituras.
    await prisma.period.update({ where: { id: periodId }, data: { status: 'CLOSED' } });
    const closed = await http()
      .post(`/groups/${groupId}/movements`)
      .set('Cookie', tCookie)
      .send({ periodId, type: 'EXPENSE', amount: 1_000, occurredOn: '2027-12-20', description: 'Tarde', categoryId: cat.id })
      .expect(422);
    expect(closed.body.code).toBe('PERIOD_CLOSED');

    // Un usuario de otro curso no ve nada.
    const outsider = await prisma.user.create({ data: { email: `otro-${groupId}@e2e.cl` } });
    const oCookie = await login(outsider.email);
    await http().get(`/groups/${groupId}/periods/${periodId}/summary`).set('Cookie', oCookie).expect(403);
  });

  it('crear curso, familia, invitar apoderado y aceptar con consentimiento', async () => {
    const http = () => request(app.getHttpServer());
    const stamp = Date.now();
    const email = `admin-${stamp}@e2e.cl`;
    const guardianEmail = `apoderada.soto.${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email } });
    const aCookie = await login(email);

    const created = await http().post('/groups').set('Cookie', aCookie)
      .send({ schoolName: 'Colegio Nuevo', groupName: '1° Básico A', year: 2027, openingBalance: 30000 }).expect(201);
    const gid = created.body.groupId;
    const cats = await http().get(`/groups/${gid}/categories`).set('Cookie', aCookie).expect(200);
    expect(cats.body.length).toBe(12);

    const fam = await http().post(`/groups/${gid}/families`).set('Cookie', aCookie).send({ displayName: 'Familia Soto' }).expect(201);
    const inv = await http().post(`/groups/${gid}/invitations`).set('Cookie', aCookie)
      .send({ email: guardianEmail.toUpperCase(), role: 'GUARDIAN', familyId: fam.body.id }).expect(201);
    const token = new URL(inv.body.devLink).searchParams.get('token')!;

    const preview = await http().get('/invitations/preview').query({ token }).expect(200);
    expect(preview.body).toMatchObject({ email: guardianEmail, role: 'GUARDIAN', groupName: '1° Básico A' });

    // Sin aceptar la política no entra.
    await http().post('/invitations/accept').send({ token, name: 'María Soto', accepted: { privacy: CURRENT_LEGAL.privacy } }).expect(400);
    const accepted = await http().post('/invitations/accept').send({ token, name: 'María Soto', accepted: CURRENT_LEGAL }).expect(201);
    const gCookie = (accepted.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    await http().post('/invitations/accept').send({ token, name: 'María Soto', accepted: CURRENT_LEGAL }).expect(410);

    const mine = await http().get('/me/groups').set('Cookie', gCookie).expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].roles).toEqual(['GUARDIAN']);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: guardianEmail }, include: { consents: true, termsAcceptances: true } });
    expect([user.consents.length, user.termsAcceptances.length]).toEqual([1, 1]);

    // El apoderado no administra miembros.
    await http().get(`/groups/${gid}/admin`).set('Cookie', gCookie).expect(403);
    const admin = await http().get(`/groups/${gid}/admin`).set('Cookie', aCookie).expect(200);
    expect(admin.body.memberships).toHaveLength(2);
    expect(admin.body.invitations).toHaveLength(0);

    await http().post(`/groups/${gid}/periods`).set('Cookie', aCookie).send({ year: 2027 }).expect(409);
    await http().post(`/groups/${gid}/periods`).set('Cookie', aCookie).send({ year: 2028 }).expect(201);
  });

  it('adjunta comprobantes validando contenido y permisos', async () => {
    const http = () => request(app.getHttpServer());
    const stamp = Date.now();
    const tEmail = `tes-rec-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: tEmail } });
    const tCookie = await login(tEmail);
    const { groupId: gid, periodId: pid } = (
      await http().post('/groups').set('Cookie', tCookie).send({ schoolName: 'Colegio R', groupName: 'Curso R', year: 2027 }).expect(201)
    ).body;
    const cat = (await http().get(`/groups/${gid}/categories`).set('Cookie', tCookie)).body.find((c: { type: string }) => c.type === 'EXPENSE');
    const mov = await http().post(`/groups/${gid}/movements`).set('Cookie', tCookie)
      .send({ periodId: pid, type: 'EXPENSE', amount: 5000, occurredOn: '2027-03-10', description: 'Materiales', categoryId: cat.id }).expect(201);

    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    const up = await http().post(`/groups/${gid}/movements/${mov.body.id}/receipts`).set('Cookie', tCookie)
      .attach('file', pdf, { filename: 'boleta marzo.pdf', contentType: 'application/pdf' }).expect(201);

    // Un HTML renombrado a .pdf se rechaza por contenido.
    await http().post(`/groups/${gid}/movements/${mov.body.id}/receipts`).set('Cookie', tCookie)
      .attach('file', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'x.pdf', contentType: 'application/pdf' }).expect(400);

    const got = await http().get(`/groups/${gid}/receipts/${up.body.id}`).set('Cookie', tCookie).expect(200);
    expect(got.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(got.body).subarray(0, 5).toString()).toBe('%PDF-');

    const list = await http().get(`/groups/${gid}/periods/${pid}/movements`).set('Cookie', tCookie).expect(200);
    expect(list.body.items[0].receipts).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { groupId: gid, action: 'receipt.view' } })).toBe(1);

    // Otro usuario sin membresía no lo ve.
    const oEmail = `otro-rec-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: oEmail } });
    const oCookie = await login(oEmail);
    await http().get(`/groups/${gid}/receipts/${up.body.id}`).set('Cookie', oCookie).expect(403);
  });

  it('actividades: presupuesto vs. ejecución', async () => {
    const http = () => request(app.getHttpServer());
    const email = `act-${Date.now()}@e2e.cl`;
    await prisma.user.create({ data: { email } });
    const cookie = await login(email);
    const { groupId: gid, periodId: pid } = (
      await http().post('/groups').set('Cookie', cookie).send({ schoolName: 'Colegio A', groupName: 'Curso A', year: 2027 }).expect(201)
    ).body;
    const act = await http().post(`/groups/${gid}/activities`).set('Cookie', cookie)
      .send({ periodId: pid, name: 'Paseo fin de año', date: '2027-12-05', budget: 50_000 }).expect(201);
    await http().post(`/groups/${gid}/activities`).set('Cookie', cookie)
      .send({ periodId: pid, name: 'Fuera', date: '2028-01-05', budget: 1 }).expect(422);
    const cat = (await http().get(`/groups/${gid}/categories`).set('Cookie', cookie)).body.find((c: { name: string }) => c.name === 'Transporte');
    await http().post(`/groups/${gid}/movements`).set('Cookie', cookie)
      .send({ periodId: pid, type: 'EXPENSE', amount: 30_000, occurredOn: '2027-11-20', description: 'Reserva bus', categoryId: cat.id, activityId: act.body.id }).expect(201);
    const list = await http().get(`/groups/${gid}/periods/${pid}/activities`).set('Cookie', cookie).expect(200);
    expect(list.body[0]).toMatchObject({ name: 'Paseo fin de año', budget: 50_000, spent: 30_000, remaining: 20_000, executionRate: 60 });
    expect(list.body[0].movements).toEqual([expect.objectContaining({ type: 'EXPENSE', amount: 30_000, description: 'Reserva bus' })]);
    const movs = await http().get(`/groups/${gid}/periods/${pid}/movements`).set('Cookie', cookie).expect(200);
    expect(movs.body.items.find((m: { description: string }) => m.description === 'Reserva bus').activity).toMatchObject({ id: act.body.id, name: 'Paseo fin de año' });
    // Editar presupuesto: se recalcula lo disponible; fecha fuera del año se rechaza.
    await http().post(`/groups/${gid}/activities/${act.body.id}`).set('Cookie', cookie).send({ name: 'Paseo fin de año', date: '2028-01-02', budget: 80_000 }).expect(422);
    await http().post(`/groups/${gid}/activities/${act.body.id}`).set('Cookie', cookie).send({ name: 'Paseo fin de año', date: null, budget: 80_000 }).expect(200);
    const edited = await http().get(`/groups/${gid}/periods/${pid}/activities`).set('Cookie', cookie).expect(200);
    expect(edited.body[0]).toMatchObject({ budget: 80_000, spent: 30_000, remaining: 50_000, date: null });
    expect(await prisma.auditLog.count({ where: { groupId: gid, action: 'activity.update' } })).toBe(1);
    await http().post(`/groups/${gid}/activities/${act.body.id}/status`).set('Cookie', cookie).send({ status: 'DONE' }).expect(204);
    // Marcada como realizada por error: vuelve a planificada y queda en la bitácora.
    await http().post(`/groups/${gid}/activities/${act.body.id}/status`).set('Cookie', cookie).send({ status: 'PLANNED' }).expect(204);
    const back = await http().get(`/groups/${gid}/periods/${pid}/activities`).set('Cookie', cookie).expect(200);
    expect(back.body[0].status).toBe('PLANNED');
    expect(await prisma.auditLog.count({ where: { groupId: gid, action: 'activity.status' } })).toBe(2);
  });

  it('cierre de período con destino de excedentes y traspaso', async () => {
    const http = () => request(app.getHttpServer());
    const email = `cierre-${Date.now()}@e2e.cl`;
    await prisma.user.create({ data: { email } });
    const cookie = await login(email);
    const { groupId: gid, periodId: pid } = (
      await http().post('/groups').set('Cookie', cookie).send({ schoolName: 'Colegio C', groupName: 'Curso C', year: 2027, openingBalance: 100_000 }).expect(201)
    ).body;
    const cat = (await http().get(`/groups/${gid}/categories`).set('Cookie', cookie)).body.find((c: { name: string }) => c.name === 'Regalos');
    await http().post(`/groups/${gid}/movements`).set('Cookie', cookie)
      .send({ periodId: pid, type: 'EXPENSE', amount: 30_000, occurredOn: '2027-12-10', description: 'Regalo profesora', categoryId: cat.id }).expect(201);

    const bad = await http().post(`/groups/${gid}/periods/${pid}/close`).set('Cookie', cookie)
      .send({ allocations: [{ destination: 'CARRY_OVER', amount: 60_000 }], confirmation: 'Cerrar período 2027' }).expect(422);
    expect(bad.body.code).toBe('ALLOCATION_MISMATCH');

    const allocations = [{ destination: 'CARRY_OVER', amount: 50_000 }, { destination: 'REFUND_FAMILIES', amount: 20_000, note: '$1.000 por familia' }];
    // Sin la frase exacta no se cierra (ni con otro año, ni vacía).
    await http().post(`/groups/${gid}/periods/${pid}/close`).set('Cookie', cookie).send({ allocations }).expect(400);
    const wrong = await http().post(`/groups/${gid}/periods/${pid}/close`).set('Cookie', cookie).send({ allocations, confirmation: 'Cerrar período 2026' }).expect(422);
    expect(wrong.body.code).toBe('CONFIRMATION_MISMATCH');
    const ok = await http().post(`/groups/${gid}/periods/${pid}/close`).set('Cookie', cookie)
      .send({ allocations, confirmation: '  cerrar  periodo 2027 ' }).expect(201);
    expect(ok.body.closure.finalBalance).toBe(70_000);
    const next = await prisma.period.findUniqueOrThrow({ where: { id: ok.body.nextPeriodId } });
    expect([next.year, next.openingBalance, next.status]).toEqual([2028, 50_000, 'OPEN']);

    const closed = await http().post(`/groups/${gid}/movements`).set('Cookie', cookie)
      .send({ periodId: pid, type: 'EXPENSE', amount: 1_000, occurredOn: '2027-12-20', description: 'Tarde', categoryId: cat.id }).expect(422);
    expect(closed.body.code).toBe('PERIOD_CLOSED');
    await http().post(`/groups/${gid}/periods/${pid}/close`).set('Cookie', cookie).send({ allocations: [], confirmation: 'Cerrar período 2027' }).expect(422);
    const closure = await http().get(`/groups/${gid}/periods/${pid}/closure`).set('Cookie', cookie).expect(200);
    expect(closure.body.allocations).toHaveLength(2);
  });
});
