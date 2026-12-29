# Despliegue de Colectia en Google Cloud

Arquitectura: dos servicios de Cloud Run (`colectia-web` y `colectia-api`), un job de Cloud Run para las migraciones, Cloud SQL PostgreSQL 17, un bucket privado para los comprobantes y Secret Manager. Región: `southamerica-west1` (Santiago).

```
navegador ──HTTPS──▶ colectia-web (Next.js) ──/api/*──▶ colectia-api (NestJS) ──socket──▶ Cloud SQL
                                                              └──────────────▶ bucket de comprobantes
```

El navegador solo habla con la web. La web reenvía `/api/*` a la API, así que la cookie de sesión es de primera parte y la API no necesita estar en el mismo dominio.

## 0. Requisitos (los hace Carlos)

- Proyecto de GCP con facturación activa. Este documento usa `PROJECT_ID`.
- `gcloud` instalado y con sesión iniciada (`gcloud auth login`).
- Proveedor de correo con SMTP y dominio de envío verificado (SPF y DKIM).
- Dominio, por ejemplo `colectia.cl` (se registra en NIC Chile).

## 1. Variables

```bash
export PROJECT_ID=colectia-prod
export REGION=southamerica-west1
export REPO=colectia
export SQL_INSTANCE=colectia-db
export BUCKET=${PROJECT_ID}-comprobantes
gcloud config set project $PROJECT_ID
```

## 2. APIs, registro de imágenes y cuentas de servicio

```bash
gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com cloudbuild.googleapis.com storage.googleapis.com \
  monitoring.googleapis.com logging.googleapis.com clouderrorreporting.googleapis.com

gcloud artifacts repositories create $REPO --repository-format=docker --location=$REGION

gcloud iam service-accounts create colectia-api --display-name="Colectia API"
gcloud iam service-accounts create colectia-web --display-name="Colectia web"
export API_SA=colectia-api@${PROJECT_ID}.iam.gserviceaccount.com
export WEB_SA=colectia-web@${PROJECT_ID}.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$API_SA --role=roles/cloudsql.client
```

## 3. Base de datos

Usa `--edition=ENTERPRISE` de forma explícita. En PostgreSQL 16 y superiores, Cloud SQL puede crear la instancia como Enterprise Plus si no se indica, y esa edición cuesta bastante más.

```bash
gcloud sql instances create $SQL_INSTANCE \
  --database-version=POSTGRES_17 --edition=ENTERPRISE --tier=db-g1-small \
  --region=$REGION --storage-auto-increase \
  --backup-start-time=07:00 --enable-point-in-time-recovery --retained-backups-count=14 \
  --deletion-protection

gcloud sql databases create colectia --instance=$SQL_INSTANCE
DB_PASS=$(openssl rand -base64 30 | tr -d '/+=')
gcloud sql users create colectia --instance=$SQL_INSTANCE --password="$DB_PASS"
```

`db-g1-small` es de núcleo compartido y no tiene SLA. Alcanza para un curso. Si suben a varios cursos, pasen a un tier dedicado.

## 4. Bucket de comprobantes (privado)

```bash
gcloud storage buckets create gs://$BUCKET --location=$REGION \
  --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets add-iam-policy-binding gs://$BUCKET \
  --member=serviceAccount:$API_SA --role=roles/storage.objectUser
```

La API valida los permisos y entrega el archivo. El bucket nunca se expone.

## 5. Secretos

```bash
CONN=$(gcloud sql instances describe $SQL_INSTANCE --format='value(connectionName)')
printf 'postgresql://colectia:%s@localhost/colectia?host=/cloudsql/%s' "$DB_PASS" "$CONN" \
  | gcloud secrets create database-url --data-file=-
printf '%s' 'CLAVE_SMTP_DEL_PROVEEDOR' | gcloud secrets create smtp-pass --data-file=-
# Secreto de la tarea diaria de recordatorios (sección 8b).
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create cron-secret --data-file=-

for s in database-url smtp-pass cron-secret; do
  gcloud secrets add-iam-policy-binding $s --member=serviceAccount:$API_SA --role=roles/secretmanager.secretAccessor
done
```

## 6. Construir las imágenes

Desde la raíz del repositorio:

```bash
export IMG=${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}
# En producción despliega siempre desde un tag de release (docs/RELEASES.md): git switch --detach v1.2.0
export TAG=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD)
cat > /tmp/cloudbuild.yaml <<EOF2
steps:
- name: gcr.io/cloud-builders/docker
  args: [build, -f, deploy/api.Dockerfile, -t, $IMG/api:$TAG, .]
- name: gcr.io/cloud-builders/docker
  args: [build, -f, deploy/api.Dockerfile, --target, migrate, -t, $IMG/migrate:$TAG, .]
- name: gcr.io/cloud-builders/docker
  args: [build, -f, deploy/web.Dockerfile, -t, $IMG/web:$TAG, .]
images: [$IMG/api:$TAG, $IMG/migrate:$TAG, $IMG/web:$TAG]
EOF2
gcloud builds submit --config=/tmp/cloudbuild.yaml .
```

## 7. Migraciones (antes de cada despliegue de la API)

```bash
gcloud run jobs deploy colectia-migrate --image=$IMG/migrate:$TAG --region=$REGION \
  --service-account=$API_SA --set-cloudsql-instances=$CONN \
  --set-secrets=DATABASE_URL=database-url:latest --max-retries=0
gcloud run jobs execute colectia-migrate --region=$REGION --wait
```

## 8. API

`WEB_URL` tiene que ser la URL pública final de la web, porque con ella se arman los enlaces de los correos. En el primer despliegue usa la URL `*.run.app` de la web, y cámbiala cuando exista el dominio.

`MAIL_FROM` tiene que usar el dominio verificado en el proveedor de correo. En Resend es `correo.colectia.cl`, no `colectia.cl`.

```bash
gcloud run deploy colectia-api --image=$IMG/api:$TAG --region=$REGION \
  --service-account=$API_SA --add-cloudsql-instances=$CONN \
  --set-secrets=DATABASE_URL=database-url:latest,SMTP_PASS=smtp-pass:latest,CRON_SECRET=cron-secret:latest \
  --set-env-vars=WEB_URL=https://app.colectia.cl,PLATFORM_ADMINS=TU_CORREO,COURSE_CREATION=trial,TRUST_PROXY_HOPS=2,STORAGE_DRIVER=gcs,GCS_BUCKET=$BUCKET,MAIL_DRIVER=smtp,SMTP_HOST=smtp.proveedor.com,SMTP_PORT=465,SMTP_USER=usuario,MAIL_FROM='Colectia <no-responder@correo.colectia.cl>' \
  --no-allow-unauthenticated --min-instances=0 --max-instances=3 --memory=512Mi
```

La API queda privada (`--no-allow-unauthenticated`). Solo la cuenta de servicio de la web puede invocarla:

```bash
gcloud run services add-iam-policy-binding colectia-api --region=$REGION \
  --member=serviceAccount:$WEB_SA --role=roles/run.invoker
```

La web obtiene un token de identidad de Google del servidor de metadatos y lo envía en `X-Serverless-Authorization` (se activa con `API_IDENTITY_TOKEN=true`, ver §9). Cloud Run revisa ese encabezado antes de que la solicitud llegue a la API; cualquier llamada directa a la URL de la API sin token recibe 403. Compruébalo después de desplegar:

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$(gcloud run services describe colectia-api --region=$REGION --format='value(status.url)')/health"   # 403
curl -s https://URL_DE_LA_WEB/api/health   # {"ok":true}
```

## 8b. Recordatorios diarios de cuotas

Cada curso los activa desde su resumen financiero ("Recordatorios de cuotas", apagados por defecto). Cloud Scheduler llama una vez al día a `POST /internal/reminders/run` con el encabezado `X-Cron-Secret`. Cada familia recibe como máximo un correo por semana, solo con sus propias cuotas vencidas o que vencen en 3 días.

```bash
gcloud services enable cloudscheduler.googleapis.com
export SCHED_SA=colectia-scheduler@$PROJECT_ID.iam.gserviceaccount.com
gcloud iam service-accounts create colectia-scheduler
gcloud run services add-iam-policy-binding colectia-api --region=$REGION \
  --member=serviceAccount:$SCHED_SA --role=roles/run.invoker
API_URL=$(gcloud run services describe colectia-api --region=$REGION --format='value(status.url)')
gcloud scheduler jobs create http colectia-recordatorios --location=$REGION \
  --schedule='0 10 * * *' --time-zone='America/Santiago' \
  --uri="$API_URL/internal/reminders/run" --http-method=POST \
  --headers="X-Cron-Secret=$(gcloud secrets versions access latest --secret=cron-secret)" \
  --oidc-service-account-email=$SCHED_SA --oidc-token-audience="$API_URL"
```

Sin `CRON_SECRET` el endpoint responde 404. Para probarlo: `gcloud scheduler jobs run colectia-recordatorios --location=$REGION`.

## 9. Web

```bash
API_URL=$(gcloud run services describe colectia-api --region=$REGION --format='value(status.url)')
gcloud run deploy colectia-web --image=$IMG/web:$TAG --region=$REGION \
  --service-account=$WEB_SA --set-env-vars=API_INTERNAL_URL=$API_URL,API_IDENTITY_TOKEN=true \
  --allow-unauthenticated --min-instances=0 --max-instances=3 --memory=512Mi
```

## 10. Dominio propio con balanceador de carga global

Decisión del 2026-12-15: balanceador de carga externo global. En `southamerica-west1` Cloud Run no permite mapear dominios directamente ([documentación](https://docs.cloud.google.com/run/docs/mapping-custom-domains)).

Costo según la [página de precios](https://cloud.google.com/load-balancing/pricing) (consultada en dic-2026): USD 0,025 por hora por las primeras 5 reglas de reenvío, unos USD 18 al mes, más USD 0,008 por GiB procesado. Las dos reglas de abajo (HTTPS y redirección HTTP) caben en ese mismo cargo.

```bash
export DOMAIN=app.colectia.cl

gcloud compute addresses create colectia-ip --global
gcloud compute addresses describe colectia-ip --global --format='value(address)'
# → crea un registro A de $DOMAIN con esa IP en tu DNS y espera a que propague.

gcloud compute network-endpoint-groups create colectia-web-neg --region=$REGION \
  --network-endpoint-type=serverless --cloud-run-service=colectia-web
gcloud compute backend-services create colectia-web-backend --global \
  --load-balancing-scheme=EXTERNAL_MANAGED
gcloud compute backend-services add-backend colectia-web-backend --global \
  --network-endpoint-group=colectia-web-neg --network-endpoint-group-region=$REGION

gcloud compute url-maps create colectia-lb --default-service=colectia-web-backend
gcloud compute ssl-certificates create colectia-cert --domains=$DOMAIN --global
gcloud compute target-https-proxies create colectia-https --url-map=colectia-lb --ssl-certificates=colectia-cert
gcloud compute forwarding-rules create colectia-https-rule --global \
  --load-balancing-scheme=EXTERNAL_MANAGED --address=colectia-ip \
  --target-https-proxy=colectia-https --ports=443

# Redirección de http a https
gcloud compute url-maps import colectia-redirect --global <<EOF2
name: colectia-redirect
defaultUrlRedirect:
  httpsRedirect: true
  redirectResponseCode: MOVED_PERMANENTLY_DEFAULT
EOF2
gcloud compute target-http-proxies create colectia-http --url-map=colectia-redirect
gcloud compute forwarding-rules create colectia-http-rule --global \
  --load-balancing-scheme=EXTERNAL_MANAGED --address=colectia-ip \
  --target-http-proxy=colectia-http --ports=80
```

El certificado administrado se activa recién cuando el DNS apunta a la IP. Puede tardar hasta un par de horas: `gcloud compute ssl-certificates describe colectia-cert --global`.

Cuando responda por `https://$DOMAIN`:

```bash
# La web solo acepta tráfico que llegue por el balanceador
gcloud run services update colectia-web --region=$REGION --ingress=internal-and-cloud-load-balancing
# Los enlaces de los correos apuntan al dominio final
gcloud run services update colectia-api --region=$REGION --update-env-vars=WEB_URL=https://$DOMAIN
```

Con el balanceador delante, la cadena de proxies hasta la API cambia. Revisa `TRUST_PROXY_HOPS` con una prueba real del límite por IP antes de abrir a las familias.

## 11. Después del primer despliegue

- Entra con tu correo (el de `PLATFORM_ADMINS`) y crea el curso. Así se valida el envío del correo. Las demás directivas crean solas su primer curso, y te llega un correo por cada uno. Marca los dos cursos fundadores en el menú de tu cuenta → «Administrar Colectia» → Cursos.
- Sube un comprobante y ábrelo, para validar el bucket.
- Crea las alertas de la §12 y provoca un error para ver que llega el correo.
- Haz la prueba de restauración de la §13 antes de cargar datos reales.

## 12. Monitoreo y alertas

Sin servicios de terceros: los registros quedan en Cloud Logging del mismo proyecto. En Cloud Run la API escribe una línea JSON por evento con `severity`; los errores llevan la traza en `message`, que es el formato que [Error Reporting](https://docs.cloud.google.com/error-reporting/docs/formatting-error-messages) agrupa solo. `GET /health` de la API revisa también la base, y la web lo expone como `/api/health`, así un solo chequeo prueba web, API y base.

```bash
# 1. Canal de correo para las alertas
gcloud beta monitoring channels create --display-name="Carlos" --type=email \
  --channel-labels=email_address=TU_CORREO
CANAL=$(gcloud beta monitoring channels list --filter='displayName="Carlos"' --format='value(name)')

# 2. Chequeo de disponibilidad cada 5 minutos desde 3 regiones.
#    HOST: el dominio (§10) o, antes de tenerlo, el host *.run.app de la web.
gcloud monitoring uptime create colectia-health --resource-type=uptime-url \
  --resource-labels=host=HOST,project_id=$PROJECT_ID \
  --protocol=https --path=/api/health --period=5 --timeout=10 --status-codes=200 \
  --regions=usa-oregon,usa-virginia,south-america
CHECK_ID=$(gcloud monitoring uptime list-configs --filter='displayName="colectia-health"' --format='value(name.basename())')

# 3. Alertas (archivos en deploy/monitoring/)
sed "s/UPTIME_CHECK_ID/$CHECK_ID/" deploy/monitoring/disponibilidad.yaml > /tmp/disponibilidad.yaml
for f in deploy/monitoring/errores-log.yaml deploy/monitoring/http-5xx.yaml deploy/monitoring/disco-sql.yaml /tmp/disponibilidad.yaml; do
  gcloud monitoring policies create --policy-from-file=$f --notification-channels=$CANAL
done
```

Qué avisa cada una: errores en los registros (máximo un correo cada 30 min), más de 3 respuestas 5xx en 5 minutos, la app sin responder 10 minutos desde 2 regiones, y el disco de la base sobre 80 %. Además, en la consola de Error Reporting activa "Configurar notificaciones" para recibir un correo cuando aparece un error nuevo.

Para probarlo, detén la base unos minutos en un horario sin uso (`gcloud sql instances patch $SQL_INSTANCE --activation-policy=NEVER`, y luego `ALWAYS`): debe llegar la alerta de disponibilidad.

## 13. Prueba de restauración de respaldo

La copia de seguridad solo vale si se restauró alguna vez. `deploy/restore-test.sh` clona la base a un instante pasado con recuperación a un punto en el tiempo, calcula una huella (conteo y hash de ids e importes por tabla, `deploy/verify-restore.sql`) en producción y en la copia con el mismo corte, las compara y borra la copia.

```bash
export DB_PASS=...   # clave del usuario colectia (§3)
deploy/restore-test.sh                       # corte: hace 30 minutos
deploy/restore-test.sh 2027-02-10T15:00:00Z  # o un instante elegido
```

Necesita `psql` y [`cloud-sql-proxy`](https://docs.cloud.google.com/sql/docs/postgres/sql-proxy). La copia es una instancia completa y cobra mientras existe; el script la borra al terminar, también si falla. Si quedó una por un corte de conexión: `gcloud sql instances list` y bórrala.

Hazla antes de cargar datos reales y luego una vez por trimestre. Registra cada prueba en `docs/restauraciones.md` (fecha, corte, minutos que tardó, resultado). El tiempo que tarda el clon es el tiempo mínimo que la app estaría caída si hubiera que restaurar de verdad.

## Variables de entorno

| Servicio | Variable | Uso |
| :------- | :------- | :-- |
| API | `DATABASE_URL` | Secreto. Conexión por socket de Cloud SQL |
| API | `WEB_URL` | URL pública de la web: enlaces de correo y CORS |
| API | `TRUST_PROXY_HOPS` | `2` en Cloud Run detrás de la web, para leer la IP real |
| API | `STORAGE_DRIVER`, `GCS_BUCKET` | `gcs` y el nombre del bucket. `local` está prohibido en producción |
| API | `ALLOW_EPHEMERAL_STORAGE`, `UPLOAD_DIR` | Solo demos: `true` permite `STORAGE_DRIVER=local` en producción. Los comprobantes se pierden al redesplegar. `UPLOAD_DIR` debe ser escribible (ej. `/tmp/comprobantes`) |
| API | `MAIL_DRIVER` | `smtp`. `console` está prohibido en producción |
| API | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Datos del proveedor de correo |
| API | `CRON_SECRET` | Secreto. Protege `POST /internal/reminders/run` (recordatorios diarios) |
| API | `PLATFORM_ADMINS` | Correos separados por coma con acceso a «Administrar Colectia»: crean cursos sin tope, habilitan a otros (M-18) y reciben los avisos de cursos nuevos y solicitudes |
| API | `COURSE_CREATION` | `trial`: cualquier cuenta crea un primer curso con 60 días de prueba. `list`: solo cuentas habilitadas. Si falta o está mal escrita, vale `list`. En la demo no se define. Para frenar un abuso, cámbiala a `list`: no afecta a los cursos que ya existen |
| API | `LOG_FORMAT` | `json` fuerza registros JSON; `text` los apaga. Por defecto JSON en Cloud Run y texto en el resto |
| Web | `API_INTERNAL_URL` | URL `*.run.app` de `colectia-api`. Se lee al arrancar, no al compilar |
| Web | `API_IDENTITY_TOKEN` | `true` en Cloud Run: adjunta el token de identidad para la API privada. Apagado en Render/Vercel y en local |
