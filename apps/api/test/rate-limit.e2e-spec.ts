// El límite por IP vive en Postgres: sobrevive a reinicios y lo comparten las instancias.
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

async function makeApp(): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  await app.init();
  return app;
}

describe('Límite de solicitudes persistente (e2e)', () => {
  let a: INestApplication;
  let b: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    process.env.RATE_LIMIT_DISABLED = 'false';
    a = await makeApp();
    b = await makeApp();
    prisma = a.get(PrismaService);
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: 'invitations.preview:' } } });
  });

  afterAll(async () => {
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: 'invitations.preview:' } } });
    await a.close();
    await b.close();
  });

  it('cuenta entre instancias y bloquea al pasar el máximo', async () => {
    // invitations.preview: 60 por 15 min. 59 en una instancia, 1 en la otra = 60, aún permitido.
    for (let i = 0; i < 59; i++) {
      const res = await request(a.getHttpServer()).get('/invitations/preview?token=no-existe');
      expect(res.status).not.toBe(429);
    }
    expect((await request(b.getHttpServer()).get('/invitations/preview?token=no-existe')).status).not.toBe(429);
    // La solicitud 61, en cualquiera de las dos, se rechaza.
    expect((await request(a.getHttpServer()).get('/invitations/preview?token=no-existe')).status).toBe(429);
    expect((await request(b.getHttpServer()).get('/invitations/preview?token=no-existe')).status).toBe(429);
  });

  it('se reinicia cuando vence la ventana', async () => {
    await prisma.rateLimitHit.updateMany({
      where: { key: { startsWith: 'invitations.preview:' } },
      data: { resetAt: new Date(Date.now() - 1000) },
    });
    expect((await request(b.getHttpServer()).get('/invitations/preview?token=no-existe')).status).not.toBe(429);
    const row = await prisma.rateLimitHit.findFirstOrThrow({ where: { key: { startsWith: 'invitations.preview:' } } });
    expect(row.count).toBe(1);
  });
});
