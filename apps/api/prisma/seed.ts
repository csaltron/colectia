// Datos de desarrollo: un curso de ejemplo con las categorías del PRD (sección 5.3).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

export const DEFAULT_CATEGORIES = {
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
  for (const n of ['Familia A', 'Familia B', 'Familia C']) {
    await prisma.family.create({ data: { groupId: group.id, displayName: n } });
  }
  console.log(`Curso de prueba creado: ${group.id} (admin ${email})`);
}

main().finally(() => prisma.$disconnect());
