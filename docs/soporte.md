# Soporte: curso sin administrador

Decisión de Carlos (2026-12-18, M-41): cada directiva crea y administra su propio curso. La administración de Colectia ve la lista de cursos con datos de operación (curso, colegio, creador, administradores, número de familias y miembros, período), nunca sus finanzas ni los nombres de sus familias, y no figura como miembro.

Todo curso tiene siempre al menos un administrador (la app no deja quitar ni bajar de rol al último). Si un curso tiene uno solo, la página de Miembros le pide invitar a un segundo.

## Si el único administrador ya no está

Pasa si deja de responder, pierde su cuenta de correo o fallece. Tesorería y directiva siguen viendo las finanzas; lo que se pierde es invitar personas y cambiar roles.

1. La solicitud debe venir del curso: alguien de la directiva o tesorería, por escrito. Guarda ese mensaje.
2. Confirma por otro medio (llamada, colegio) que quien lo pide pertenece a la directiva.
3. En «Administrar Colectia» → Cursos, busca el curso y copia su id (la línea gris bajo cada curso).
4. Corre el script con las variables de la API (base de datos y correo):

   ```bash
   pnpm --filter api build
   cd apps/api
   node dist/support/invite-admin.js --group <id del curso> --email <correo del nuevo admin> \
     --by <tu correo de PLATFORM_ADMINS> --reason "Solicitud de <nombre>, <rol>, el <fecha>: <motivo>"
   ```

   En Cloud Run: ejecútalo como job con la imagen de la API y `--command node --args dist/support/invite-admin.js,...`.

5. La persona recibe la invitación por correo, acepta los términos y la política de privacidad y queda como administradora.

Qué queda registrado:

- En la bitácora del curso: «Colectia · Invitó a una persona» (sin tu nombre).
- En el historial de la plataforma (`PlatformAuditLog`): tu correo, el curso, el correo invitado y el motivo. Solo lo ve la administración de Colectia.

No hay botón para esto en la app a propósito: agregar un administrador da acceso a todas las finanzas del curso, y es el permiso más delicado de la plataforma.

# Soporte: eliminar datos personales

Lo normal es que no haga falta soporte: cada persona elimina su cuenta desde el menú del avatar y el administrador del curso elimina los datos de una familia desde Miembros. Usa el script cuando alguien lo pide por escrito y no puede entrar.

1. Confirma que quien lo pide controla ese correo (que escriba desde él).
2. Corre el script con las variables de la API. No pongas nombres ni correos en `--reason`: ese texto se conserva.

   ```bash
   cd apps/api
   node dist/support/delete-data.js --email <correo> --by <tu correo de PLATFORM_ADMINS> --reason "Solicitud por correo del <fecha>"
   node dist/support/delete-data.js --family <id> --by <tu correo> --reason "..."
   ```

Se aplican los mismos bloqueos que en la app. `--override` levanta solo uno: haber registrado o validado dinero en un período abierto. Úsalo ante un pedido formal, después de que la directiva guarde lo que necesita para rendir.

## Después de restaurar un respaldo

Un respaldo anterior trae de vuelta los datos ya eliminados. Cada eliminación deja una línea en los registros de la API (`account.delete user=<id>` o `family.anonymize family=<id>`), fuera de la base. Tras restaurar, busca las posteriores al corte y repítelas con `--user <id> --override` o `--family <id>`. Los registros de Cloud Logging duran 30 días por defecto, más que los 14 respaldos diarios.

## Cuánto tardan en desaparecer las copias

- Base de datos: hasta que rota el último respaldo que las contiene (14 copias diarias, deploy/README.md §3).
- Comprobantes: se borran al cerrar su período (de inmediato si ya estaba cerrado) y quedan 7 días más, por la eliminación temporal (soft delete) que Cloud Storage activa por defecto en los buckets nuevos.

# Soporte: abuso de la creación de cursos

Con `COURSE_CREATION=trial` nadie aprueba los cursos antes. Llega un correo por cada curso creado; revísalo en «Administrar Colectia» → Cursos, donde se marcan los repetidos y las pruebas por terminar.

- Para frenar la creación de cursos: cambia `COURSE_CREATION` a `list` en la API. Los cursos que ya existen no cambian.
- Para que una cuenta no cree más: habilítala y luego quítale el permiso en Cuentas habilitadas.
- Las invitaciones tienen un tope por curso y por cuenta (`INVITATION_LIMITS` en `packages/domain`). Las que envía soporte no cuentan.
- Todavía no hay forma de suspender un curso desde la app.
