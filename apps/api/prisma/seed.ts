// Datos de desarrollo: un curso de ejemplo con las categorías del PRD (sección 5.3).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });


const DEFAULT_CATEGORIES = {
  INCOME: ['Cuotas', 'Aportes extraordinarios', 'Donaciones', 'Actividades de recaudación', 'Otros ingresos'],
  EXPENSE: ['Actividades', 'Celebraciones', 'Materiales', 'Transporte', 'Alimentación', 'Regalos', 'Otros gastos'],
} as const;

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com';
  const user = await prisma.user.upsert({ where: { email }, update: {}, create: { email, name: 'Administrador' } });
  const org = await prisma.organization.create({ data: { name: 'Comunidad de prueba' } });
  const school = await prisma.school.create({ data: { organizationId: org.id, name: 'Colegio de prueba', commune: 'Santiago' } });
  const group = await prisma.group.create({ data: { schoolId: school.id, name: '3° Básico A' } });
  await prisma.period.create({ data: { groupId: group.id, year: 2027, openingBalance: 0 } });
  await prisma.membership.create({ data: { userId: user.id, groupId: group.id, role: 'ADMIN' } });
  for (const type of ['INCOME', 'EXPENSE'] as const) {
    await prisma.category.createMany({ data: DEFAULT_CATEGORIES[type].map((name) => ({ groupId: group.id, type, name })) });
  }
  const period = await prisma.period.findFirstOrThrow({ where: { groupId: group.id } });
  const families = [];
  for (const n of ['Familia Pérez', 'Familia González', 'Familia Muñoz', 'Familia Rojas']) {
    families.push(await prisma.family.create({ data: { groupId: group.id, displayName: n } }));
  }

  // Datos de demostración: cuota de marzo y abril, pagos, un gasto y una anulación.
  const plan = await prisma.contributionPlan.create({
    data: { periodId: period.id, concept: 'Cuota mensual', kind: 'MONTHLY', amount: 8500, createdById: user.id },
  });
  const contributions: { id: string }[] = [];
  for (const f of families) {
    for (const due of ['2027-03-31', '2027-04-30']) {
      contributions.push(
        await prisma.contribution.create({
          data: { periodId: period.id, planId: plan.id, familyId: f.id, concept: `Cuota mensual (${due.slice(0, 7)})`, expectedAmount: 8500, dueDate: new Date(due) },
        }),
      );
    }
  }
  const pay = (i: number, amount: number, day: string, description: string) =>
    prisma.movement.create({
      data: { periodId: period.id, type: 'INCOME', amount, occurredOn: new Date(day), description, contributionId: contributions[i].id, createdById: user.id },
    });
  await pay(0, 8500, '2027-03-04', 'Transferencia cuota marzo');
  await pay(2, 8500, '2027-03-05', 'Transferencia cuota marzo');
  await pay(4, 4000, '2027-03-10', 'Abono en efectivo');
  await pay(1, 8500, '2027-04-02', 'Transferencia cuota abril');
  const dup = await pay(6, 8500, '2027-03-06', 'Transferencia cuota marzo');
  await prisma.movement.update({
    where: { id: dup.id },
    data: { status: 'VOIDED', voidedById: user.id, voidedAt: new Date(), voidReason: 'Pago registrado dos veces' },
  });
  const materiales = await prisma.category.findFirstOrThrow({ where: { groupId: group.id, type: 'EXPENSE', name: 'Materiales' } });
  const diaAlumno = await prisma.activity.create({
    data: { periodId: period.id, name: 'Día del alumno', description: 'Colación y regalo para el curso', date: new Date('2027-05-11'), budget: 60000, ownerId: user.id },
  });
  await prisma.activity.create({
    data: { periodId: period.id, name: 'Paseo fin de año', date: new Date('2027-12-03'), budget: 150000, ownerId: user.id },
  });
  const alimentacion = await prisma.category.findFirstOrThrow({ where: { groupId: group.id, type: 'EXPENSE', name: 'Alimentación' } });
  await prisma.movement.create({
    data: { periodId: period.id, type: 'EXPENSE', amount: 42500, occurredOn: new Date('2027-05-10'), description: 'Colaciones', categoryId: alimentacion.id, activityId: diaAlumno.id, createdById: user.id },
  });
  await prisma.movement.create({
    data: { periodId: period.id, type: 'EXPENSE', amount: 12990, occurredOn: new Date('2027-03-12'), description: 'Cartulinas y plumones', categoryId: materiales.id, createdById: user.id },
  });
  console.log(`Curso de prueba creado: ${group.id} (admin ${email})`);
}

main().finally(() => prisma.$disconnect());
