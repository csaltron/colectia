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

5. La persona recibe la invitación por correo, acepta la política de privacidad y queda como administradora.

Qué queda registrado:

- En la bitácora del curso: «Colectia · Invitó a una persona» (sin tu nombre).
- En el historial de la plataforma (`PlatformAuditLog`): tu correo, el curso, el correo invitado y el motivo. Solo lo ve la administración de Colectia.

No hay botón para esto en la app a propósito: agregar un administrador da acceso a todas las finanzas del curso, y es el permiso más delicado de la plataforma.
