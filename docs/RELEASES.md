# Versiones, releases y rollback

La versión de Colectia vive en los tags de git con formato `vMAYOR.MENOR.PARCHE` ([SemVer 2.0.0](https://semver.org/lang/es/)). No se usa el campo `version` de los `package.json`: el tag es la única fuente de verdad.

## Qué número subir

| Cambio | Ejemplo | Sube |
| --- | --- | --- |
| Corrección sin cambio de comportamiento esperado | Arreglo en el cálculo de un saldo, texto mal escrito | `patch` |
| Funcionalidad nueva compatible con lo existente | Vista de actividades en lista, filtro nuevo | `minor` |
| Cambio incompatible para usuarios, datos o API | Migración que borra o renombra columnas, flujo que deja de existir | `major` |

Mientras el producto esté en 0.x (antes del lanzamiento en producción), SemVer permite cambios incompatibles en `minor`. La regla propuesta es pasar a `v1.0.0` el día que se cargan datos reales de un curso.

## Publicar una versión

1. Mezcla los PRs a `main` y espera el CI en verde.
2. En GitHub: Actions → Release → Run workflow → rama `main` → elige `patch`, `minor` o `major`.
3. El workflow:
   - se niega a publicar si el job `test` del CI no está en verde para ese commit, o si no hay cambios desde el último tag;
   - calcula la versión siguiente desde el último tag (sin tags parte de `v0.0.0`);
   - crea el tag y la GitHub Release con las notas generadas desde los títulos de los PRs;
   - agrega una sección "Base de datos" que lista las migraciones nuevas desde la versión anterior.

El tag no despliega nada. Render y Vercel siguen desplegando cada push a `main`; el tag marca un punto conocido y probado al que se puede volver. En producción en Google Cloud las imágenes se etiquetan con el tag (ver `deploy/README.md` §6).

## Rollback

Elige el escalón más bajo que resuelva el problema.

### 1. Volver al despliegue anterior (minutos, sin tocar git)

- API en Render: servicio → Deploys → Rollback en un despliegue exitoso anterior. Reutiliza el artefacto ya construido. Al hacerlo desde el panel Render apaga el autodeploy; vuelve a encenderlo en Settings cuando `main` esté corregido. Render guarda una cantidad limitada de artefactos según el plan. [Docs](https://render.com/docs/rollbacks)
- Web en Vercel: proyecto → Instant Rollback. En el plan Hobby solo permite volver al despliegue de producción inmediatamente anterior. Después del rollback Vercel deja de publicar los pushes a `main` hasta que promuevas un despliegue (botón Manage o `vercel promote`). [Docs](https://vercel.com/docs/instant-rollback)

### 2. Volver a cualquier versión etiquetada

Sirve cuando el despliegue anterior ya no está disponible o hay que retroceder más de un paso.

```bash
git fetch --tags
git switch -c rollback/v0.3.0 origin/main
git restore --source=v0.3.0 --staged --worktree :/   # deja el código idéntico a v0.3.0
git commit -m "Rollback a v0.3.0"
git push -u origin rollback/v0.3.0                   # abre PR, CI, mezcla → Render y Vercel despliegan
```

Así queda un solo commit que se puede revisar, y la historia no se reescribe. Después publica un `patch` nuevo: nunca se mueve ni se borra un tag ya publicado.

En Google Cloud no hace falta git: redespliega la imagen del tag anterior (`gcloud run deploy ... --image=$IMG/api:v0.3.0`) o mueve el tráfico a la revisión anterior con `gcloud run services update-traffic`.

### 3. La base de datos no vuelve atrás sola

Prisma Migrate solo aplica migraciones hacia adelante. Volver el código a una versión anterior deja la base con el esquema nuevo. Para que eso no rompa nada:

- Las migraciones deben ser compatibles hacia atrás (expandir y luego contraer): en una versión se agrega la columna o tabla nueva; recién en una versión posterior, cuando ningún código desplegado la usa, se elimina la vieja. Nunca renombrar ni borrar en el mismo release que introduce el reemplazo.
- Antes de `prisma migrate deploy` en la demo, crea una rama de Neon como punto de restauración, con nombre de la versión (por ejemplo `pre-v0.4.0`) desde la consola de Neon o con `neonctl branches create --name pre-v0.4.0`. La restauración por punto en el tiempo del plan Free solo alcanza 6 horas hacia atrás, así que la rama es la red de seguridad real. [Docs](https://neon.com/docs/introduction/history-window)
- Si la release lista migraciones en "Base de datos", revisa este punto antes de hacer rollback de código.
