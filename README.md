# Colectia

Plataforma web para gestionar finanzas, aportes, actividades y rendiciones de cursos escolares en Chile.
Organiza, administra y comparte con transparencia.

## Estructura

| Carpeta | Qué es |
| --- | --- |
| `packages/domain` | Reglas de negocio puras (saldo, estados de aporte, permisos, validación Zod). Sin dependencias de framework. |
| `apps/api` | API NestJS + Prisma + PostgreSQL. Único componente que toca la base de datos. |
| `apps/web` | Interfaz Next.js. Llama a la API con cookie de sesión. |

## Reglas que no se negocian

- Montos en pesos chilenos como enteros (`Int`). Nunca `float`.
- Los movimientos confirmados no se borran: se anulan con motivo y quedan en la bitácora.
- El saldo usa solo movimientos confirmados. Los aportes son compromisos, no dinero.
- Cada endpoint verifica el permiso del usuario en el curso (`AccessService.require`).
- Sin telemetría de terceros (datos de familias).

## Desarrollo local

Requisitos: Node 22+, pnpm 10, PostgreSQL (o `docker compose up -d db`).

```bash
pnpm install           # también compila el dominio y genera el cliente Prisma
cp apps/api/.env.example apps/api/.env   # cambia PLATFORM_ADMINS y SEED_ADMIN_EMAIL por tu correo
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate          # crea las tablas
pnpm db:seed             # curso de prueba; usa SEED_ADMIN_EMAIL
pnpm dev:api             # http://localhost:3000
pnpm dev:web             # http://localhost:3001
```

En desarrollo el enlace de acceso se imprime en la consola de la API (aún no se envía correo).

Solo los correos de `PLATFORM_ADMINS` (y los que ellos habiliten en «Administrar Colectia») pueden crear cursos, igual que en producción. Si ya tenías un `apps/api/.env`, agrégale `PLATFORM_ADMINS=tu correo` y reinicia la API.

## Pruebas

```bash
pnpm --filter @colectia/domain test   # reglas de dinero y permisos
pnpm --filter api test:e2e            # flujo completo contra PostgreSQL (DATABASE_URL)
```

## Producción

Ver [deploy/README.md](deploy/README.md): Cloud Run, Cloud SQL, bucket de comprobantes y correo SMTP. CI en `.github/workflows/ci.yml`.

## Versiones y rollback

Tags `vX.Y.Z` con versionado semántico, publicados desde Actions → Release. Cómo elegir el número y cómo volver a una versión anterior: [docs/RELEASES.md](docs/RELEASES.md).

## Después de cada `git pull`

```bash
pnpm install          # dependencias nuevas, dominio y cliente Prisma
pnpm db:migrate       # solo si cambió apps/api/prisma/schema.prisma
rm -rf apps/web/.next # si la web queda en blanco o con estilos viejos
```
