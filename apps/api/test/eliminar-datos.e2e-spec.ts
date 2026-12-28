// Eliminación de datos personales: cuenta propia y familia retirada. Los montos no cambian.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal, CURRENT_LEGAL } from './legal.js';
import { PrivacyService } from '../src/privacy/privacy.service.js';
import { FileCleanupService } from '../src/storage/file-cleanup.service.js';
import { ReceiptStorage } from '../src/storage/storage.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

describe('Eliminar datos personales (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: ReceiptStorage;
  const sent: { to: string; subject: string }[] = [];
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `del-${email}-${Date.now()}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return acceptLegal(app, (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0]);
  }

  /** Curso con admin, tesorero, y un apoderado de Familia Soto con un pago aprobado y su nota. */
  async function course() {
    const s = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const emails = { admin: `adm-del-${s}@e2e.cl`, treasurer: `tes-del-${s}@e2e.cl`, guardian: `apo-del-${s}@e2e.cl` };
    const a = await login(emails.admin);
    const { groupId, periodId } = (await http().post('/groups').set('Cookie', a).send({ schoolName: 'Colegio Del', groupName: `Curso ${s}`, year: 2033 }).expect(201)).body;
    const fam = async (displayName: string) => (await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName }).expect(201)).body;
    const old = await fam('sotto');
    const soto = (await http().post(`/groups/${groupId}/families/${old.id}`).set('Cookie', a).send({ displayName: 'soto' }).expect(200)).body;
    const sotoRojas = await fam('soto rojas');
    const join_ = async (email: string, role: string, familyId?: string) => {
      const inv = (await http().post(`/groups/${groupId}/invitations`).set('Cookie', a).send({ email, role, familyId }).expect(201)).body;
      const token = new URL(inv.devLink).searchParams.get('token');
      await http().post('/invitations/accept').send({ token, name: `Nombre ${role}`, accepted: CURRENT_LEGAL }).expect(201);
      return login(email);
    };
    const t = await join_(emails.treasurer, 'TREASURER');
    const g = await join_(emails.guardian, 'GUARDIAN', soto.id);
    await http().post(`/groups/${groupId}/contribution-plans`).set('Cookie', t).send({ periodId, concept: 'Cuota', kind: 'ANNUAL', amount: 5000, dueDates: ['2033-04-05'] }).expect(201);
    const due = await prisma.contribution.findFirstOrThrow({ where: { periodId, familyId: soto.id } });
    const report = (
      await http().post(`/groups/${groupId}/payment-reports`).set('Cookie', g)
        .field('contributionId', due.id).field('amount', '5000').field('paidOn', '2033-04-01').field('note', 'pagó la abuela Rosa')
        .attach('file', PNG, 'transferencia Juan Soto.png').expect(201)
    ).body;
    return { s, emails, a, t, g, groupId, periodId, soto, sotoRojas, due, reportId: report.id as string };
  }
  type Course = Awaited<ReturnType<typeof course>>;
  const approve = (c: Course) => http().post(`/groups/${c.groupId}/payment-reports/${c.reportId}/review`).set('Cookie', c.t).send({ decision: 'APPROVE' }).expect(200);
  const balance = async (c: Course) => (await http().get(`/groups/${c.groupId}/periods/${c.periodId}/summary`).set('Cookie', c.a).expect(200)).body.balance;
  const close = async (c: Course) => {
    const amount = await balance(c);
    await http().post(`/groups/${c.groupId}/periods/${c.periodId}/close`).set('Cookie', c.a)
      .send({ confirmation: 'Cerrar período 2033', allocations: [{ destination: 'COMMON_FUND', amount }] }).expect((r) => expect(r.status).toBeLessThan(300));
  };
  /** Todo lo guardado del curso, para buscar restos. */
  const dump = async (c: Course) =>
    JSON.stringify([
      await prisma.auditLog.findMany({ where: { groupId: c.groupId } }),
      await prisma.movement.findMany({ where: { periodId: c.periodId } }),
      await prisma.paymentReport.findMany({ where: { periodId: c.periodId } }),
      await prisma.receipt.findMany({ where: { movement: { periodId: c.periodId } } }),
      await prisma.contribution.findMany({ where: { periodId: c.periodId } }),
      await prisma.invitation.findMany({ where: { groupId: c.groupId } }),
      await prisma.family.findMany({ where: { groupId: c.groupId } }),
    ]);

  beforeAll(async () => {
    process.env.UPLOAD_DIR = await mkdtemp(join(tmpdir(), 'colectia-del-'));
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue({ send: async (m: { to: string; subject: string }) => void sent.push(m) })
      .compile();
    app = mod.createNestApplication();
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(ReceiptStorage);
  });
  afterAll(async () => {
    await app.close();
  });

  it('la cuenta propia: se bloquea con un pago por revisar y luego se elimina sin tocar el dinero', async () => {
    const c = await course();
    const status = await http().get('/auth/me/deletion').set('Cookie', c.g).expect(200);
    expect(status.body.blockers.map((b: { code: string }) => b.code)).toEqual(['PENDING_REPORT']);
    await http().post('/auth/me/deletion').set('Cookie', c.g).send({ confirmation: c.emails.guardian }).expect(409);

    await approve(c);
    const { storageKey } = await prisma.paymentReport.findUniqueOrThrow({ where: { id: c.reportId } });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: c.emails.guardian } });
    const grant = await prisma.courseCreatorGrant.create({ data: { email: c.emails.guardian, note: 'mamá del curso' } });
    const platformLog = await prisma.platformAuditLog.create({
      data: { actorEmail: 'x@e2e.cl', action: 'creator.grant', reason: `Lo pidió Nombre GUARDIAN (${c.emails.guardian})`, data: { email: c.emails.guardian, maxGroups: 1 } },
    });
    expect(await dump(c)).toContain('abuela Rosa');

    await http().post('/auth/me/deletion').set('Cookie', c.g).send({ confirmation: 'otro' }).expect(422);
    await http().post('/auth/me/deletion').set('Cookie', c.g).send({ confirmation: c.emails.guardian.toUpperCase() }).expect(204);

    await http().get('/auth/me').set('Cookie', c.g).expect(401);
    const gone = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect([gone.name, gone.email.includes(c.s), !!gone.deletedAt]).toEqual([null, false, true]);
    expect(await prisma.loginToken.count({ where: { email: c.emails.guardian } })).toBe(0);
    // La constancia de lo que aceptó se conserva, ya sin nombre ni correo.
    expect(await prisma.consent.count({ where: { userId: user.id } })).toBe(1);
    expect(await prisma.termsAcceptance.count({ where: { userId: user.id } })).toBe(1);
    const g2 = await prisma.courseCreatorGrant.findUniqueOrThrow({ where: { id: grant.id } });
    expect([g2.email, g2.note, !!g2.revokedAt]).toEqual(['Correo eliminado', null, true]);
    const p2 = await prisma.platformAuditLog.findUniqueOrThrow({ where: { id: platformLog.id } });
    expect(JSON.stringify(p2)).not.toMatch(/apo-del|Nombre GUARDIAN/);
    expect(p2.data).toMatchObject({ maxGroups: 1 });

    const rest = await dump(c);
    expect(rest).not.toContain(c.emails.guardian);
    expect(rest).not.toContain('abuela Rosa');
    expect(rest).not.toContain('Juan Soto');
    expect(await balance(c)).toBe(5000);
    expect(sent.at(-1)).toMatchObject({ to: c.emails.guardian, subject: 'Tu cuenta de Colectia fue eliminada' });

    const audit = (await http().get(`/groups/${c.groupId}/audit`).set('Cookie', c.a).expect(200)).body;
    expect(audit.entries[0]).toMatchObject({ label: 'Eliminó su cuenta', actor: { name: 'Persona eliminada', email: null } });
    expect(JSON.stringify(audit)).not.toContain('colectia.invalid');

    // El comprobante respalda la rendición: sigue disponible, con nombre neutro, hasta el cierre.
    const file = () => http().get(`/groups/${c.groupId}/payment-reports/${c.reportId}/file`).set('Cookie', c.t);
    await app.get(FileCleanupService).run();
    expect((await file().expect(200)).headers['content-disposition']).not.toContain('Juan');
    await close(c);
    await file().expect(410);
    await expect(storage.get(storageKey)).rejects.toThrow();
    expect(await prisma.fileDeletion.count({ where: { storageKey } })).toBe(0);

    // El correo queda libre: volver a entrar crea una cuenta nueva, sin cursos.
    const again = await login(c.emails.guardian);
    expect((await http().get('/me/groups').set('Cookie', again).expect(200)).body).toEqual([]);
  });

  it('no deja un curso sin administrador ni borra a quien registró dinero en un período abierto', async () => {
    const c = await course();
    await approve(c);
    const codes = async (cookie: string) => (await http().get('/auth/me/deletion').set('Cookie', cookie).expect(200)).body.blockers.map((b: { code: string }) => b.code);
    expect(await codes(c.a)).toEqual(['LAST_ADMIN']);
    expect(await codes(c.t)).toEqual(['OPEN_PERIOD_MONEY']);
    await http().post('/auth/me/deletion').set('Cookie', c.t).send({ confirmation: c.emails.treasurer }).expect(409);

    // Soporte puede adelantar lo del período abierto, pero no dejar el curso sin administrador.
    const privacy = app.get(PrivacyService);
    const support = { by: 'soporte@e2e.cl', reason: 'Solicitud formal', override: true };
    const id = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    await expect(privacy.deleteAccount(await id(c.emails.admin), support)).rejects.toThrow('único administrador');

    // Al cerrar el período, el tesorero queda libre.
    await prisma.period.update({ where: { id: c.periodId }, data: { status: 'CLOSED' } });
    expect(await codes(c.t)).toEqual([]);
    await prisma.period.update({ where: { id: c.periodId }, data: { status: 'OPEN' } });
    await privacy.deleteAccount(await id(c.emails.treasurer), support);
    expect(await balance(c)).toBe(5000);
  });

  it('la familia: solo el admin, desactivada y sin deuda; no toca a la familia de nombre parecido', async () => {
    const c = await course();
    const url = `/groups/${c.groupId}/families/${c.soto.id}/anonymize`;
    const send = (cookie: string, confirmation = 'Familia Soto') => http().post(url).set('Cookie', cookie).send({ confirmation });
    await send(c.t).expect(403);
    expect((await send(c.a).expect(409)).body.message).toContain('desactiva');
    await http().post(`/groups/${c.groupId}/families/${c.soto.id}/active`).set('Cookie', c.a).send({ active: false }).expect(204);
    expect((await send(c.a).expect(409)).body.message).toContain('por revisar');
    await approve(c);
    const extra = await prisma.contribution.create({ data: { periodId: c.periodId, familyId: c.soto.id, concept: 'Rifa', expectedAmount: 2000, dueDate: new Date('2033-05-05') } });
    expect((await send(c.a).expect(409)).body.message).toContain('1 cuota(s) pendientes');
    await http().post(`/groups/${c.groupId}/contributions/${extra.id}/exempt`).set('Cookie', c.t).send({ exempt: true, reason: 'Cesantía del papá' }).expect(200);

    const category = await prisma.category.findFirstOrThrow({ where: { groupId: c.groupId, type: 'INCOME' } });
    const mv = await http().post(`/groups/${c.groupId}/movements`).set('Cookie', c.t)
      .send({ periodId: c.periodId, type: 'INCOME', amount: 1000, occurredOn: '2033-04-02', categoryId: category.id, description: 'Donación Familia Soto y Familia Soto Rojas' }).expect(201);
    const payment = await prisma.movement.findFirstOrThrow({ where: { contributionId: c.due.id } });
    await http().post(`/groups/${c.groupId}/movements/${payment.id}/receipts`).set('Cookie', c.t).attach('file', PNG, 'cartola Soto.png').expect(201);
    const receipt = await prisma.receipt.findFirstOrThrow({ where: { movementId: payment.id } });

    await send(c.a, 'Soto').expect(422);
    expect((await send(c.a).expect(200)).body.displayName).toBe('Familia retirada 1');
    await send(c.a).expect(409);

    const rest = await dump(c);
    for (const gone of ['Familia Soto"', 'Familia Sotto', 'Cesantía', 'abuela Rosa', 'cartola', 'Juan Soto', c.emails.guardian]) expect(rest).not.toContain(gone);
    expect(rest).toContain('Familia Soto Rojas');
    const moved = mv.body.movement?.id ?? mv.body.id;
    expect((await prisma.movement.findUniqueOrThrow({ where: { id: moved } })).description).toBe('Donación Familia retirada 1 y Familia Soto Rojas');
    expect(await balance(c)).toBe(6000);
    // Los comprobantes esperan al cierre, también uno que tesorería adjunte después de eliminar los datos.
    await http().get(`/groups/${c.groupId}/receipts/${receipt.id}`).set('Cookie', c.a).expect(200);
    await http().post(`/groups/${c.groupId}/movements/${payment.id}/receipts`).set('Cookie', c.t).attach('file', PNG, 'otra.png').expect(201);
    // La boleta de otro movimiento no es de la familia: se conserva.
    await http().post(`/groups/${c.groupId}/movements/${mv.body.movement?.id ?? mv.body.id}/receipts`).set('Cookie', c.t).attach('file', PNG, 'boleta.png').expect(201);

    // El apoderado pierde el acceso, y su cuenta sigue viva y sin vínculo con la familia.
    await http().get(`/groups/${c.groupId}/periods/${c.periodId}/summary`).set('Cookie', c.g).expect(403);
    await http().get('/auth/me').set('Cookie', c.g).expect(200);
    const guardian = await prisma.user.findUniqueOrThrow({ where: { email: c.emails.guardian } });
    expect(await prisma.membership.count({ where: { userId: guardian.id, familyId: { not: null } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { groupId: c.groupId, actorId: guardian.id, entity: 'PaymentReport' } })).toBe(0);

    await http().post(`/groups/${c.groupId}/families/${c.soto.id}`).set('Cookie', c.a).send({ displayName: 'soto' }).expect(409);
    await http().post(`/groups/${c.groupId}/families/${c.soto.id}/active`).set('Cookie', c.a).send({ active: true }).expect(409);

    await close(c);
    const receipts = await prisma.receipt.findMany({ where: { movement: { periodId: c.periodId } }, orderBy: { createdAt: 'asc' } });
    expect(receipts.map((r) => !!r.purgedAt)).toEqual([true, true, false]);
    await http().get(`/groups/${c.groupId}/receipts/${receipt.id}`).set('Cookie', c.a).expect(410);
    await expect(storage.get(receipt.storageKey)).rejects.toThrow();
    await expect(storage.get(receipts[2].storageKey)).resolves.toBeTruthy();
    const { storageKey } = await prisma.paymentReport.findUniqueOrThrow({ where: { id: c.reportId } });
    await expect(storage.get(storageKey)).rejects.toThrow();
  });

  it('dos administradores a la vez no dejan el curso sin administrador', async () => {
    for (let i = 0; i < 4; i++) {
      const c = await course();
      await approve(c);
      await prisma.period.update({ where: { id: c.periodId }, data: { status: 'CLOSED' } });
      const m = await prisma.membership.findFirstOrThrow({ where: { groupId: c.groupId, role: 'TREASURER' } });
      await http().post(`/groups/${c.groupId}/memberships/${m.id}/role`).set('Cookie', c.a).send({ role: 'ADMIN' }).expect(200);
      const del = (cookie: string, email: string) => http().post('/auth/me/deletion').set('Cookie', cookie).send({ confirmation: email });
      // Pares: ambos eliminan su cuenta; o uno elimina la suya mientras el otro se quita el rol.
      const other = i % 2 === 0 ? del(c.t, c.emails.treasurer) : http().post(`/groups/${c.groupId}/memberships/${m.id}/remove`).set('Cookie', c.t);
      const statuses = (await Promise.all([del(c.a, c.emails.admin), other])).map((r) => r.status).sort();
      expect(statuses).toEqual([204, 409]);
      expect(await prisma.membership.count({ where: { groupId: c.groupId, role: 'ADMIN', status: 'ACTIVE' } })).toBe(1);
    }
  });

  it('elimina aunque se registren movimientos al mismo tiempo', async () => {
    const c = await course();
    await approve(c);
    const category = await prisma.category.findFirstOrThrow({ where: { groupId: c.groupId, type: 'INCOME' } });
    const add = () =>
      http().post(`/groups/${c.groupId}/movements`).set('Cookie', c.t).send({ periodId: c.periodId, type: 'INCOME', amount: 100, occurredOn: '2033-04-02', categoryId: category.id, description: 'Rifa del curso' });
    let done = false;
    const load = (async () => {
      const out: number[] = [];
      while (!done) out.push((await add()).status);
      return out;
    })();
    const res = await http().post('/auth/me/deletion').set('Cookie', c.g).send({ confirmation: c.emails.guardian });
    done = true;
    expect(res.status).toBe(204);
    expect((await load).every((s) => s === 201)).toBe(true);
  });

  it('si el almacenamiento falla, el archivo queda anotado y se borra al reintentar', async () => {
    const c = await course();
    await approve(c);
    const { storageKey } = await prisma.paymentReport.findUniqueOrThrow({ where: { id: c.reportId } });
    // Período ya cerrado: se borra al eliminar la cuenta, sin esperar nada más.
    await close(c);
    const spy = vi.spyOn(storage, 'delete').mockRejectedValue(new Error('sin red'));
    await http().post('/auth/me/deletion').set('Cookie', c.g).send({ confirmation: c.emails.guardian }).expect(204);
    expect(await prisma.fileDeletion.count({ where: { storageKey } })).toBe(1);
    await http().get(`/groups/${c.groupId}/payment-reports/${c.reportId}/file`).set('Cookie', c.t).expect(410);
    spy.mockRestore();
    await app.get(FileCleanupService).run();
    expect(await prisma.fileDeletion.count({ where: { storageKey } })).toBe(0);
    await expect(storage.get(storageKey)).rejects.toThrow();
  });
});
