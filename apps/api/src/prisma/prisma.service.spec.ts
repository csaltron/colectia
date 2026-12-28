import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from './prisma.service.js';

const conflict = () => new Prisma.PrismaClientKnownRequestError('write conflict', { code: 'P2034', clientVersion: 'test' });

describe('PrismaService.serializable', () => {
  it('reintenta cuando Postgres aborta por serialización y devuelve el resultado', async () => {
    const prisma = new PrismaService();
    const tx = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(conflict()).mockResolvedValueOnce('ok' as never);
    await expect(prisma.serializable(async () => 'ok')).resolves.toBe('ok');
    expect(tx).toHaveBeenCalledTimes(2);
  });

  it('reintenta también si el conflicto sale de una consulta cruda', async () => {
    const prisma = new PrismaService();
    const raw = new Prisma.PrismaClientKnownRequestError('Raw query failed. Code: `40001`. Message: `could not serialize access`', { code: 'P2010', clientVersion: 'test' });
    const tx = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(raw).mockResolvedValueOnce('ok' as never);
    await expect(prisma.serializable(async () => 'ok')).resolves.toBe('ok');
    expect(tx).toHaveBeenCalledTimes(2);
  });

  it('no reintenta otros errores y se rinde tras el máximo de intentos', async () => {
    const prisma = new PrismaService();
    const other = vi.spyOn(prisma, '$transaction').mockRejectedValue(new Error('otro'));
    await expect(prisma.serializable(async () => 1)).rejects.toThrow('otro');
    expect(other).toHaveBeenCalledTimes(1);
    other.mockReset().mockRejectedValue(conflict());
    await expect(prisma.serializable(async () => 1, 3)).rejects.toMatchObject({ code: 'P2034' });
    expect(other).toHaveBeenCalledTimes(3);
  });
});
