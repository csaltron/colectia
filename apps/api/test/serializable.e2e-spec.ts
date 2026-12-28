// Conflicto que Postgres recién detecta en el COMMIT: también debe reintentarse.
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Transacción serializable (e2e)', () => {
  const prisma = new PrismaService();
  afterAll(() => prisma.$disconnect());

  it('reintenta cuando el conflicto aparece al confirmar', async () => {
    const org = await prisma.organization.create({ data: { name: 'Org serializable' } });
    const school = await prisma.school.create({ data: { organizationId: org.id, name: 'Colegio' } });
    const group = await prisma.group.create({ data: { schoolId: school.id, name: 'Curso' } });
    const where = { groupId: group.id };
    const seen: number[] = [];

    await prisma.serializable(async (tx) => {
      const count = await tx.family.count({ where });
      seen.push(count);
      await tx.family.create({ data: { ...where, displayName: 'Familia Uno' } });
      if (seen.length === 1) {
        // Otra transacción lee lo mismo, escribe y confirma antes: la nuestra falla en su COMMIT.
        await prisma.$transaction(
          async (other) => {
            await other.family.count({ where });
            await other.family.create({ data: { ...where, displayName: 'Familia Dos' } });
          },
          { isolationLevel: 'Serializable' },
        );
      }
    });

    expect(seen).toEqual([0, 1]);
    expect(await prisma.family.count({ where })).toBe(2);
  });
});
