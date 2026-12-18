import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';

/** Fallo de serialización de Postgres (40001), que Prisma reporta como P2034. */
export function isSerializationFailure(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034';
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
