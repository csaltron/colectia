// Recordatorios, pagos informados por apoderados e importación de familias.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer, type MailMessage } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { RemindersService } from '../src/reminders/reminders.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal } from './legal.js';

describe('Cobranza (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sent: MailMessage[] = [];
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `cob-${email}-${Date.now()}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return acceptLegal(app, (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0]);
  }

  /** Curso con tesorero, dos familias (una con apoderado) y una cuota vencida para cada una. */
  async function setup(year: number) {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const tEmail = `tes-cob-${stamp}@e2e.cl`;
    const gEmail = `apo-cob-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: tEmail } });
    const tCookie = await login(tEmail);
    const { groupId, periodId } = (await http().post('/groups').set('Cookie', tCookie).send({ schoolName: 'Colegio Cob', groupName: '4° Básico B', year }).expect(201)).body;
    const fam1 = (await http().post(`/groups/${groupId}/families`).set('Cookie', tCookie).send({ displayName: 'Familia Uno' }).expect(201)).body.id;
    await http().post(`/groups/${groupId}/families`).set('Cookie', tCookie).send({ displayName: 'Familia Dos' }).expect(201);
    const guardian = await prisma.user.create({ data: { email: gEmail } });
    await prisma.membership.create({ data: { userId: guardian.id, groupId, role: 'GUARDIAN', familyId: fam1 } });
    const gCookie = await login(gEmail);
    await http().post(`/groups/${groupId}/contribution-plans`).set('Cookie', tCookie)
      .send({ periodId, concept: 'Cuota marzo', kind: 'MONTHLY', amount: 10_000, dueDates: [`${year}-03-31`] }).expect(201);
    const contributions = (await http().get(`/groups/${groupId}/periods/${periodId}/contributions`).set('Cookie', tCookie)).body;
    const own = contributions.find((c: { familyId: string }) => c.familyId === fam1);
    const other = contributions.find((c: { familyId: string }) => c.familyId !== fam1);
    return { groupId, periodId, tCookie, gCookie, gEmail, fam1, own, other };
  }

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue({ send: async (m: MailMessage) => void sent.push(m) })
      .compile();
    app = mod.createNestApplication();
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('familia en los pagos: la directiva ve todas, el apoderado solo la suya', async () => {
    const year = 2033;
    const s = await setup(year);
    for (const c of [s.own, s.other]) {
      await http().post(`/groups/${s.groupId}/movements`).set('Cookie', s.tCookie)
        .send({ periodId: s.periodId, type: 'INCOME', amount: 10_000, occurredOn: `${year}-03-10`, description: 'Transferencia', contributionId: c.id }).expect(201);
    }
    type Row = { contributionId: string | null; family: { displayName: string } | null };
    const staff = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/movements`).set('Cookie', s.tCookie).expect(200)).body.items as Row[];
    expect(staff.map((m) => m.family?.displayName).sort()).toEqual(['Familia Dos', 'Familia Uno']);
    const guardian = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/movements`).set('Cookie', s.gCookie).expect(200)).body.items as Row[];
    expect(guardian.find((m) => m.contributionId === s.own.id)?.family?.displayName).toBe('Familia Uno');
    expect(guardian.find((m) => m.contributionId === s.other.id)?.family).toBeNull();
  });

  it('recordatorios: opt-in, solo la deuda propia y cadencia por familia', async () => {
    const year = 2030;
    const s = await setup(year);
    const reminders = app.get(RemindersService);
    const now = new Date(`${year}-04-02T15:00:00Z`);

    // Desactivados por defecto: la tarea diaria no toca este curso.
    expect((await http().get(`/groups/${s.groupId}/reminders`).set('Cookie', s.tCookie).expect(200)).body.enabled).toBe(false);
    sent.length = 0;
    await reminders.runAll(now);
    expect(sent.filter((m) => m.to === s.gEmail).map((m) => m.subject)).toEqual([]);

    // El apoderado no puede activarlos ni enviarlos.
    await http().post(`/groups/${s.groupId}/reminders/settings`).set('Cookie', s.gCookie).send({ enabled: true }).expect(403);
    await http().post(`/groups/${s.groupId}/periods/${s.periodId}/reminders`).set('Cookie', s.gCookie).expect(403);

    await http().post(`/groups/${s.groupId}/reminders/settings`).set('Cookie', s.tCookie).send({ enabled: true }).expect(200);
    sent.length = 0;
    await reminders.runForPeriod(s.groupId, s.periodId, 'auto', undefined, now);
    const mine = sent.filter((m) => m.to === s.gEmail);
    expect(mine).toHaveLength(1);
    expect(mine[0].text).toContain('Familia Uno');
    expect(mine[0].text).toContain('Cuota marzo: $10.000 (venció 31-03-2030)');
    expect(mine[0].text).not.toContain('Familia Dos');

    // Al día siguiente no se repite (cadencia de 7 días).
    sent.length = 0;
    const r = await reminders.runForPeriod(s.groupId, s.periodId, 'auto', undefined, new Date(`${year}-04-03T15:00:00Z`));
    expect(sent).toHaveLength(0);
    expect(r.skipped).toBe(2); // Familia Uno (cadencia) y Familia Dos (sin apoderado)

    // Endpoint interno: sin secreto configurado no existe; con secreto incorrecto, prohibido.
    delete process.env.CRON_SECRET;
    await http().post('/internal/reminders/run').expect(404);
    process.env.CRON_SECRET = 'secreto-de-prueba-123';
    await http().post('/internal/reminders/run').set('X-Cron-Secret', 'otro').expect(403);
    await http().post('/internal/reminders/run').set('X-Cron-Secret', 'secreto-de-prueba-123').expect(200);
    delete process.env.CRON_SECRET;
  });

  it('pago informado: el apoderado sube comprobante y tesorería aprueba o rechaza', async () => {
    const s = await setup(2031);
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    const report = (fields: Record<string, string>, cookie = s.gCookie) => {
      const req = http().post(`/groups/${s.groupId}/payment-reports`).set('Cookie', cookie);
      for (const [k, v] of Object.entries(fields)) req.field(k, v);
      return req.attach('file', pdf, { filename: 'transferencia.pdf', contentType: 'application/pdf' });
    };

    // No puede informar pagos de otra familia, ni sobrepagar, ni fuera del año.
    await report({ contributionId: s.other.id, amount: '10000', paidOn: '2031-03-20' }).expect(403);
    expect((await report({ contributionId: s.own.id, amount: '12000', paidOn: '2031-03-20' }).expect(422)).body.code).toBe('OVERPAYMENT');
    expect((await report({ contributionId: s.own.id, amount: '10000', paidOn: '2030-12-20' }).expect(422)).body.code).toBe('DATE_OUTSIDE_PERIOD');
    // Sin archivo, rechazado.
    await http().post(`/groups/${s.groupId}/payment-reports`).set('Cookie', s.gCookie).field('contributionId', s.own.id).field('amount', '1000').field('paidOn', '2031-03-20').expect(400);

    const first = (await report({ contributionId: s.own.id, amount: '10000', paidOn: '2031-03-20', note: 'Transferencia BancoEstado' }).expect(201)).body;
    await report({ contributionId: s.own.id, amount: '5000', paidOn: '2031-03-21' }).expect(409); // ya hay uno por revisar

    // Un informado no es dinero: el saldo no cambia.
    let summary = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/summary`).set('Cookie', s.tCookie)).body;
    expect(summary.balance).toBe(0);

    // El apoderado no puede revisarlo; tesorería rechaza con motivo.
    await http().post(`/groups/${s.groupId}/payment-reports/${first.id}/review`).set('Cookie', s.gCookie).send({ decision: 'APPROVE' }).expect(403);
    await http().post(`/groups/${s.groupId}/payment-reports/${first.id}/review`).set('Cookie', s.tCookie).send({ decision: 'REJECT', reason: '' }).expect(400);
    sent.length = 0;
    await http().post(`/groups/${s.groupId}/payment-reports/${first.id}/review`).set('Cookie', s.tCookie).send({ decision: 'REJECT', reason: 'El monto no aparece en la cartola' }).expect(200);
    expect(sent[0]?.to).toBe(s.gEmail);
    await http().post(`/groups/${s.groupId}/payment-reports/${first.id}/review`).set('Cookie', s.tCookie).send({ decision: 'APPROVE' }).expect(409);

    // Nuevo informe, aprobado: crea el pago y la cuota queda pagada.
    const second = (await report({ contributionId: s.own.id, amount: '10000', paidOn: '2031-03-22' }).expect(201)).body;
    const ok = (await http().post(`/groups/${s.groupId}/payment-reports/${second.id}/review`).set('Cookie', s.tCookie).send({ decision: 'APPROVE' }).expect(200)).body;
    expect(ok.status).toBe('APPROVED');
    summary = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/summary`).set('Cookie', s.tCookie)).body;
    expect(summary.balance).toBe(10_000);
    const own = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/contributions`).set('Cookie', s.gCookie)).body;
    expect(own[0].status).toBe('PAID');
    const movements = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/movements`).set('Cookie', s.tCookie)).body.items;
    expect(movements[0]).toMatchObject({ id: ok.movementId, paymentReport: { id: second.id }, receipts: [] });

    // Lista: el apoderado ve los suyos; el comprobante lo ven tesorería y su familia, no otras.
    const list = (await http().get(`/groups/${s.groupId}/periods/${s.periodId}/payment-reports`).set('Cookie', s.gCookie).expect(200)).body;
    expect(list.map((r: { status: string }) => r.status).sort()).toEqual(['APPROVED', 'REJECTED']);
    expect(list[0].storageKey).toBeUndefined();
    await http().get(`/groups/${s.groupId}/payment-reports/${second.id}/file`).set('Cookie', s.tCookie).expect(200);
    await http().get(`/groups/${s.groupId}/payment-reports/${second.id}/file`).set('Cookie', s.gCookie).expect(200);
    const otherEmail = `apo2-cob-${Date.now()}@e2e.cl`;
    const otherUser = await prisma.user.create({ data: { email: otherEmail } });
    await prisma.membership.create({ data: { userId: otherUser.id, groupId: s.groupId, role: 'GUARDIAN', familyId: s.other.familyId } });
    const oCookie = await login(otherEmail);
    await http().get(`/groups/${s.groupId}/payment-reports/${second.id}/file`).set('Cookie', oCookie).expect(403);
    expect((await http().get(`/groups/${s.groupId}/periods/${s.periodId}/payment-reports`).set('Cookie', oCookie)).body).toHaveLength(0);
  });

  it('importa familias desde Excel y CSV con vista previa e invitaciones', async () => {
    const s = await setup(2032);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Curso');
    ws.addRow(['Familia', 'Correo apoderado']);
    ws.addRow(['Familia Uno', '']); // ya existe
    ws.addRow(['Familia Tres', `tres-${Date.now()}@e2e.cl`]);
    ws.addRow(['Familia Cuatro', 'no-es-correo']);
    ws.addRow(['Familia Cinco', '']);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    const upload = (buf: Buffer, name: string, query = '', invite = 'false', cookie = s.tCookie) =>
      http().post(`/groups/${s.groupId}/families/import${query}`).set('Cookie', cookie).field('invite', invite).attach('file', buf, { filename: name });

    await upload(xlsx, 'curso.xlsx', '?dryRun=1', 'false', s.gCookie).expect(403);
    const preview = (await upload(xlsx, 'curso.xlsx', '?dryRun=1').expect(200)).body;
    expect(preview.rows.map((r: { displayName: string; action: string }) => `${r.displayName}:${r.action}`)).toEqual([
      'Familia Uno:skip',
      'Familia Tres:create',
      'Familia Cinco:create',
    ]);
    expect(preview.errors).toHaveLength(1);
    expect(await prisma.family.count({ where: { groupId: s.groupId } })).toBe(2);

    sent.length = 0;
    const done = (await upload(xlsx, 'curso.xlsx', '', 'true').expect(200)).body;
    expect([done.created, done.invited]).toEqual([2, 1]);
    expect(sent).toHaveLength(1);
    expect(await prisma.family.count({ where: { groupId: s.groupId } })).toBe(4);

    // Repetir no duplica; CSV con punto y coma también sirve.
    expect((await upload(xlsx, 'curso.xlsx', '', 'true').expect(200)).body).toMatchObject({ created: 0, invited: 0 });
    const csv = Buffer.from('Familia;Correo\nFamilia Seis;\n', 'utf8');
    expect((await upload(csv, 'curso.csv').expect(200)).body.created).toBe(1);
    await upload(Buffer.from([0, 1, 2, 3, 0, 5, 6, 7]), 'x.bin').expect(400);
  });
});
