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

Requisitos: Node 22+, pnpm 10 y Docker abierto (o un PostgreSQL propio en el puerto 5432).

### Antes de partir: que no apunte a la demo

Los comandos de base de datos y `pnpm dev:api` usan `DATABASE_URL`. Si apunta a Neon, `pnpm db:seed` agrega un curso falso a la demo y `pnpm db:reset` la borra completa. Una variable exportada en la terminal gana sobre `apps/api/.env`. En cada terminal nueva:

```bash
unset DATABASE_URL
grep DATABASE_URL apps/api/.env   # debe decir localhost:5432 (si el archivo no existe, se crea abajo)
```

### Primera vez

```bash
pnpm install             # también compila el dominio y genera el cliente Prisma
docker compose up -d db  # base local
cp -n apps/api/.env.example apps/api/.env        # -n: no pisa el que ya tengas
cp -n apps/web/.env.example apps/web/.env.local
```

En `apps/api/.env`, pon tu correo en `PLATFORM_ADMINS` y `SEED_ADMIN_EMAIL`, y deja `MAIL_DRIVER=console`. Después:

```bash
pnpm --filter api prisma:deploy  # crea las tablas
pnpm db:seed                     # curso de prueba; solo una vez, cada corrida crea otro
```

### Arrancar

En dos terminales:

```bash
pnpm dev:api             # http://localhost:3000 (estado: /health)
pnpm dev:web             # http://localhost:3001
```

Abre http://localhost:3001 y pide el enlace con tu correo. No llega por mail: se imprime en la terminal de la API, donde dice «Correo para…». Dura 15 minutos y sirve una vez.

Con `COURSE_CREATION=trial` (como en producción) cualquier cuenta crea un primer curso con 60 días de prueba. Con `list`, el valor por defecto y el de la demo, solo los correos de `PLATFORM_ADMINS` y los que ellos habiliten en «Administrar Colectia». Si ya tenías un `apps/api/.env`, agrégale `PLATFORM_ADMINS=tu correo` y reinicia la API.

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
unset DATABASE_URL               # que no quede apuntando a Neon
pnpm install                     # dependencias nuevas, dominio y cliente Prisma
pnpm --filter api prisma:deploy  # aplica migraciones pendientes; si no hay, no hace nada
rm -rf apps/web/.next            # si la web queda en blanco o con estilos viejos
```

`pnpm db:migrate` es solo para crear una migración nueva al cambiar `apps/api/prisma/schema.prisma`: puede ofrecer reiniciar la base. `pnpm db:reset` la borra completa. Úsalos únicamente contra la base local.
