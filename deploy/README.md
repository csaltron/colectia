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
  artifactregistry.googleapis.com cloudbuild.googleapis.com storage.googleapis.com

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

```bash
gcloud run deploy colectia-api --image=$IMG/api:$TAG --region=$REGION \
  --service-account=$API_SA --add-cloudsql-instances=$CONN \
  --set-secrets=DATABASE_URL=database-url:latest,SMTP_PASS=smtp-pass:latest,CRON_SECRET=cron-secret:latest \
  --set-env-vars=WEB_URL=https://app.colectia.cl,TRUST_PROXY_HOPS=2,STORAGE_DRIVER=gcs,GCS_BUCKET=$BUCKET,MAIL_DRIVER=smtp,SMTP_HOST=smtp.proveedor.com,SMTP_PORT=465,SMTP_USER=usuario,MAIL_FROM='Colectia <no-responder@colectia.cl>' \
  --no-allow-unauthenticated --min-instances=0 --max-instances=3 --memory=512Mi
```

La API queda privada (`--no-allow-unauthenticated`). Solo la cuenta de servicio de la web puede invocarla:

```bash
gcloud run services add-iam-policy-binding colectia-api --region=$REGION \
  --member=serviceAccount:$WEB_SA --role=roles/run.invoker
```

> Pendiente en el código: hoy el proxy de la web no adjunta el token de identidad de Google. Hasta agregarlo, despliega la API con `--allow-unauthenticated`. La API ya exige sesión en cada endpoint sensible, pero cerrarla a nivel de red agrega una capa más.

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
  --service-account=$WEB_SA --set-env-vars=API_INTERNAL_URL=$API_URL \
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

- Entra con tu correo y crea el curso. Así se valida el envío del correo.
- Sube un comprobante y ábrelo, para validar el bucket.
- Restaura un respaldo en una instancia de prueba al menos una vez, antes de cargar datos reales.
- Crea alertas en Cloud Monitoring para errores 5xx de los dos servicios y para el disco de Cloud SQL.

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
| Web | `API_INTERNAL_URL` | URL de `colectia-api`. Se lee al arrancar, no al compilar |
