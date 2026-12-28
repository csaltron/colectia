// Gestión de miembros y familias: renombrar con formato fijo, cancelar invitaciones, quitar y cambiar roles.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal, CURRENT_LEGAL } from './legal.js';

describe('Miembros y familias (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `mie-${email}-${Date.now()}-${Math.random()}`;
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

  it('familias con nombre homogéneo, únicas y renombrables solo por el admin', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const aEmail = `adm-mie-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: aEmail } });
    const a = await login(aEmail);
    const { groupId } = (await http().post('/groups').set('Cookie', a).send({ schoolName: 'Colegio Mie', groupName: '6° Básico A', year: 2032 }).expect(201)).body;

    const fam = (await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'pérez  gonzález' }).expect(201)).body;
    expect(fam.displayName).toBe('Familia Pérez González');
    await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'Familia PEREZ GONZALEZ' }).expect(409);
    await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'Martina 3°B' }).expect(400);
    const soto = (await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'soto' }).expect(201)).body;

    const renamed = await http().post(`/groups/${groupId}/families/${soto.id}`).set('Cookie', a).send({ displayName: 'soto rojas' }).expect(200);
    expect(renamed.body.displayName).toBe('Familia Soto Rojas');
    await http().post(`/groups/${groupId}/families/${soto.id}`).set('Cookie', a).send({ displayName: 'Pérez González' }).expect(409);

    // El tesorero no renombra familias (decisión de Carlos).
    const tEmail = `tes-mie-${stamp}@e2e.cl`;
    const tUser = await prisma.user.create({ data: { email: tEmail } });
    const tMembership = await prisma.membership.create({ data: { userId: tUser.id, groupId, role: 'TREASURER' } });
    const t = await login(tEmail);
    await http().post(`/groups/${groupId}/families/${soto.id}`).set('Cookie', t).send({ displayName: 'Soto' }).expect(403);

    // Cancelar una invitación pendiente: desaparece y su enlace deja de servir.
    const inv = (await http().post(`/groups/${groupId}/invitations`).set('Cookie', a).send({ email: `apo-mie-${stamp}@e2e.cl`, role: 'GUARDIAN', familyId: fam.id }).expect(201)).body;
    await http().post(`/groups/${groupId}/invitations`).set('Cookie', a).send({ email: `apo-mie-${stamp}@e2e.cl`, role: 'GUARDIAN', familyId: fam.id }).expect(409);
    const token = new URL(inv.devLink).searchParams.get('token');
    await http().post(`/groups/${groupId}/invitations/${inv.id}/revoke`).set('Cookie', a).expect(204);
    expect((await http().get(`/groups/${groupId}/admin`).set('Cookie', a)).body.invitations).toHaveLength(0);
    await http().get('/invitations/preview').query({ token }).expect(410);

    // Cambiar rol y quitar, sin dejar el curso sin administrador.
    const adminMembership = await prisma.membership.findFirstOrThrow({ where: { groupId, role: 'ADMIN' } });
    await http().post(`/groups/${groupId}/memberships/${adminMembership.id}/remove`).set('Cookie', a).expect(409);
    await http().post(`/groups/${groupId}/memberships/${adminMembership.id}/role`).set('Cookie', a).send({ role: 'BOARD' }).expect(409);
    await http().post(`/groups/${groupId}/memberships/${tMembership.id}/role`).set('Cookie', a).send({ role: 'GUARDIAN' }).expect(400);
    const promoted = await http().post(`/groups/${groupId}/memberships/${tMembership.id}/role`).set('Cookie', a).send({ role: 'ADMIN' }).expect(200);
    expect(promoted.body.role).toBe('ADMIN');
    // Ahora hay dos administradores: el primero puede dejar de serlo.
    await http().post(`/groups/${groupId}/memberships/${adminMembership.id}/role`).set('Cookie', a).send({ role: 'TREASURER' }).expect(200);
    await http().get(`/groups/${groupId}/admin`).set('Cookie', a).expect(403);
    // El nuevo admin quita al tesorero; la fila queda como removida.
    await http().post(`/groups/${groupId}/memberships/${adminMembership.id}/remove`).set('Cookie', t).expect(204);
    expect((await prisma.membership.findUniqueOrThrow({ where: { id: adminMembership.id } })).status).toBe('REMOVED');
    await http().get(`/groups/${groupId}/periods/x/summary`).set('Cookie', a).expect(403);

    const actions = (await prisma.auditLog.findMany({ where: { groupId }, select: { action: true } })).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['family.rename', 'invitation.revoke', 'membership.role', 'membership.remove']));
  });

  it('cada persona edita su propio nombre', async () => {
    const email = `nom-mie-${Date.now()}@e2e.cl`;
    await prisma.user.create({ data: { email, name: 'Ana' } });
    const c = await login(email);
    await http().post('/auth/me').set('Cookie', c).send({ name: 'x' }).expect(400);
    expect((await http().post('/auth/me').set('Cookie', c).send({ name: '  Ana María Rojas ' }).expect(200)).body.name).toBe('Ana María Rojas');
    expect((await http().get('/auth/me').set('Cookie', c)).body.name).toBe('Ana María Rojas');
  });
  it('la vista de actividades se guarda en la cuenta y no acepta valores inventados', async () => {
    const email = `pref-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@e2e.cl`;
    await prisma.user.create({ data: { email } });
    const c = await login(email);
    expect((await http().get('/auth/me').set('Cookie', c).expect(200)).body.preferences).toEqual({});
    expect((await http().post('/auth/me/preferences').set('Cookie', c).send({ activitiesView: 'list' }).expect(200)).body).toEqual({ activitiesView: 'list' });
    await http().post('/auth/me/preferences').set('Cookie', c).send({ activitiesView: 'kanban' }).expect(400);
    // Otra sesión (otro dispositivo) ve la misma preferencia.
    const c2 = await login(email);
    expect((await http().get('/auth/me').set('Cookie', c2).expect(200)).body.preferences).toEqual({ activitiesView: 'list' });
    await http().post('/auth/me/preferences').send({ activitiesView: 'cards' }).expect(401);
  });
  it('un correo no puede quedar dos veces como apoderado ni en dos familias del mismo curso', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const aEmail = `adm-dup-${stamp}@e2e.cl`;
    await prisma.user.create({ data: { email: aEmail } });
    const a = await login(aEmail);
    const { groupId } = (await http().post('/groups').set('Cookie', a).send({ schoolName: 'Colegio Dup', groupName: '8° Básico A', year: 2034 }).expect(201)).body;
    const rojas = (await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'rojas' }).expect(201)).body;
    const vera = (await http().post(`/groups/${groupId}/families`).set('Cookie', a).send({ displayName: 'vera' }).expect(201)).body;

    const gEmail = `apo-dup-${stamp}@e2e.cl`;
    const gUser = await prisma.user.create({ data: { email: gEmail } });
    await prisma.membership.create({ data: { userId: gUser.id, groupId, role: 'GUARDIAN', familyId: rojas.id } });

    const same = await http().post(`/groups/${groupId}/invitations`).set('Cookie', a).send({ email: gEmail.toUpperCase(), role: 'GUARDIAN', familyId: rojas.id }).expect(409);
    expect(same.body.message).toBe(`Familia Rojas ya tiene a ese apoderado (${gEmail}).`);
    const other = await http().post(`/groups/${groupId}/invitations`).set('Cookie', a).send({ email: gEmail, role: 'GUARDIAN', familyId: vera.id }).expect(409);
    expect(other.body.message).toContain('ya es apoderado de Familia Rojas');

    // Una invitación antigua a otra familia no mueve al apoderado al aceptarla.
    const token = `old-inv-${stamp}-xxxxxxxxxxxxxxxx`;
    await prisma.invitation.create({ data: { groupId, email: gEmail, role: 'GUARDIAN', familyId: vera.id, tokenHash: hashToken(token), invitedById: gUser.id, expiresAt: new Date(Date.now() + 60_000) } });
    const accepted = await http().post('/invitations/accept').send({ token, name: 'Apoderado Dup', accepted: CURRENT_LEGAL });
    expect(accepted.status).toBe(409);
    const m = await prisma.membership.findFirstOrThrow({ where: { userId: gUser.id, groupId } });
    expect(m.familyId).toBe(rojas.id);
  });
});
