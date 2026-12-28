// Paginación de movimientos: páginas completas, filtros en la API y totales sobre todo el período.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { DomainErrorFilter } from '../src/common/domain-error.filter.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashToken } from '../src/auth/tokens.js';
import { acceptLegal } from './legal.js';

interface Row { id: string; type: string; amount: number; occurredOn: string; status: string; family: { id: string } | null }
interface Page {
  items: Row[];
  page: number;
  pageSize: number;
  total: number;
  totals: { income: number; expense: number };
  filters: { months: string[]; categories: string[]; activities: { name: string }[]; families: { id: string }[] };
}

describe('Movimientos paginados (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let groupId: string;
  let periodId: string;
  let families: string[];
  let activityId: string;
  let staff: string;
  let guardian: string;
  const http = () => request(app.getHttpServer());

  async function login(email: string): Promise<string> {
    const token = `mov-${email}-${Math.random()}`;
    await prisma.loginToken.create({ data: { email, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
    const res = await http().post('/auth/verify').send({ token }).expect(204);
    return acceptLegal(app, (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0]);
  }
  const get = async (query: Record<string, string | number> = {}, cookie = staff) =>
    (await http().get(`/groups/${groupId}/periods/${periodId}/movements`).query(query).set('Cookie', cookie).expect(200)).body as Page;

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.useGlobalFilters(new DomainErrorFilter());
    await app.init();
    prisma = app.get(PrismaService);

    const org = await prisma.organization.create({ data: { name: 'Org mov' } });
    const school = await prisma.school.create({ data: { organizationId: org.id, name: 'Colegio mov' } });
    groupId = (await prisma.group.create({ data: { schoolId: school.id, name: 'Curso mov' } })).id;
    periodId = (await prisma.period.create({ data: { groupId, year: 2027, openingBalance: 5_000 } })).id;
    const users: { id: string; email: string }[] = [];
    for (const k of ['tes', 'apo']) users.push(await prisma.user.create({ data: { email: `${k}-${groupId}@e2e.cl` } }));
    families = [];
    for (const n of ['Familia Uno', 'Familia Dos']) families.push((await prisma.family.create({ data: { groupId, displayName: n } })).id);
    await prisma.membership.create({ data: { userId: users[0].id, groupId, role: 'TREASURER' } });
    await prisma.membership.create({ data: { userId: users[1].id, groupId, role: 'GUARDIAN', familyId: families[0] } });
    staff = await login(users[0].email);
    guardian = await login(users[1].email);

    const createdById = users[0].id;
    // «Otros» existe como ingreso y como egreso: el filtro por nombre reúne ambas.
    const otherIn = await prisma.category.create({ data: { groupId, type: 'INCOME', name: 'Otros' } });
    const otherOut = await prisma.category.create({ data: { groupId, type: 'EXPENSE', name: 'Otros' } });
    activityId = (await prisma.activity.create({ data: { periodId, name: 'Paseo', budget: 0 } })).id;
    // 60 movimientos con la misma fecha, hora de creación y monto: el caso difícil para no repetir ni perder filas.
    const createdAt = new Date('2027-03-10T12:00:00Z');
    const same = { periodId, createdById, createdAt, amount: 1_000, occurredOn: new Date('2027-03-10') };
    await prisma.movement.createMany({
      data: [
        ...Array.from({ length: 40 }, (_, i) => ({ ...same, type: 'INCOME' as const, description: `Ingreso ${i}`, categoryId: otherIn.id })),
        ...Array.from({ length: 20 }, (_, i) => ({ ...same, type: 'EXPENSE' as const, description: `Egreso ${i}`, categoryId: otherOut.id })),
        { ...same, type: 'INCOME', amount: 9_000, status: 'VOIDED', voidReason: 'Duplicado', description: 'Anulado', categoryId: otherIn.id },
        { ...same, type: 'EXPENSE', amount: 7_000, occurredOn: new Date('2027-04-30'), description: 'Bus', categoryId: otherOut.id, activityId },
      ],
    });
    const plan = await prisma.contributionPlan.create({ data: { periodId, concept: 'Cuota', kind: 'ANNUAL', amount: 3_000, createdById } });
    for (const familyId of families) {
      const c = await prisma.contribution.create({ data: { periodId, planId: plan.id, familyId, concept: 'Cuota', expectedAmount: 3_000, dueDate: new Date('2027-05-31') } });
      await prisma.movement.create({ data: { periodId, createdById, type: 'INCOME', amount: 3_000, occurredOn: new Date('2027-05-01'), description: 'Pago', contributionId: c.id } });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(['date-desc', 'date-asc', 'amount-desc', 'amount-asc'])('recorre todas las páginas sin repetir ni perder movimientos (%s)', async (sort) => {
    const rows: Row[] = [];
    for (let page = 1; page <= 3; page++) {
      const p = await get({ page, sort });
      expect(p).toMatchObject({ page, pageSize: 25, total: 64 });
      rows.push(...p.items);
    }
    expect(rows).toHaveLength(64);
    expect(new Set(rows.map((r) => r.id)).size).toBe(64);
    const [field, dir] = sort.split('-');
    const values = rows.map((r) => (field === 'date' ? Date.parse(r.occurredOn) : r.amount));
    expect(values).toEqual([...values].sort((a, b) => (dir === 'asc' ? a - b : b - a)));
  });

  it('los totales y el saldo consideran todo el período, no la página', async () => {
    const p = await get({ pageSize: 5 });
    expect(p.items).toHaveLength(5);
    expect(p.totals).toEqual({ income: 46_000, expense: 27_000 }); // sin el anulado
    const summary = (await http().get(`/groups/${groupId}/periods/${periodId}/summary`).set('Cookie', staff).expect(200)).body;
    expect(summary).toMatchObject({ totalIncome: 46_000, totalExpense: 27_000, balance: 24_000 });
  });

  it('filtra por tipo, mes, fecha, categoría, actividad y familia', async () => {
    expect(await get({ type: 'EXPENSE' })).toMatchObject({ total: 21, totals: { income: 0, expense: 27_000 } });
    expect((await get({ month: '2027-04' })).total).toBe(1); // incluye el último día del mes
    expect((await get({ month: '2027-03' })).total).toBe(61);
    expect((await get({ since: '2027-04-30' })).total).toBe(3);
    expect((await get({ category: 'Otros' })).total).toBe(62);
    expect((await get({ category: 'Pago de aporte' })).total).toBe(2);
    expect((await get({ activity: 'any' })).total).toBe(1);
    expect((await get({ activity: activityId, type: 'INCOME' })).total).toBe(0);
    expect((await get({ family: families[1] })).total).toBe(1);
    // Las opciones no dependen del filtro activo.
    const { filters } = await get({ type: 'INCOME', month: '2027-03' });
    expect(filters.months).toEqual(['2027-05', '2027-04', '2027-03']);
    expect(filters.categories).toEqual(['Otros', 'Pago de aporte']);
    expect(filters.activities.map((a) => a.name)).toEqual(['Paseo']);
    expect(filters.families.map((f) => f.id)).toEqual([families[1], families[0]]);
  });

  it('el apoderado no puede averiguar los pagos de otra familia con el filtro', async () => {
    expect(await get({ family: families[1] }, guardian)).toMatchObject({ items: [], total: 0, totals: { income: 0, expense: 0 } });
    const own = await get({ family: families[0] }, guardian);
    expect(own.items.map((m) => m.family?.id)).toEqual([families[0]]);
    expect(own.filters.families.map((f) => f.id)).toEqual([families[0]]);
  });

  it('página fuera de rango muestra la última; parámetros inválidos se rechazan', async () => {
    const last = await get({ page: 99 });
    expect(last.page).toBe(3);
    expect(last.items).toHaveLength(14);
    for (const bad of [{ page: 0 }, { pageSize: 101 }, { month: '2027-13' }, { sort: 'x' }]) {
      await http().get(`/groups/${groupId}/periods/${periodId}/movements`).query(bad).set('Cookie', staff).expect(400);
    }
  });
});
