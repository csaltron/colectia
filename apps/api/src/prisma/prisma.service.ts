import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';

/**
 * Fallo de serialización de Postgres (40001). Prisma lo reporta como P2034 si ocurre en una
 * consulta, pero si Postgres lo detecta en el COMMIT deja pasar el error del adaptador sin convertir.
 */
export function isSerializationFailure(e: unknown): boolean {
  // Una consulta cruda ($queryRaw) lo reporta como P2010, con el código de Postgres en el mensaje.
  if (e instanceof Prisma.PrismaClientKnownRequestError) return e.code === 'P2034' || (e.code === 'P2010' && e.message.includes('Code: `40001`'));
  if (!(e instanceof Error) || e.name !== 'DriverAdapterError') return false;
  return (e.cause as { kind?: string } | undefined)?.kind === 'TransactionWriteConflict';
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Transacción serializable con reintentos. Con este aislamiento Postgres aborta una de
   * dos transacciones concurrentes que se cruzan (p. ej. dos pagos a la misma cuota);
   * la práctica recomendada es reintentarla. Sin reintento, el usuario veía un error 500.
   * El callback no debe tener efectos fuera de la base (correos, archivos).
   */
  async serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, attempts = 4): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await this.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (e) {
        if (!isSerializationFailure(e) || i >= attempts) throw e;
        await new Promise((r) => setTimeout(r, 20 * i + Math.floor(Math.random() * 30)));
      }
    }
  }
}
